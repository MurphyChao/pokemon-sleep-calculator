import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
	type BoxEntry,
	canMint,
	defaultEvolution,
	evolutionChoices,
	finalFormOf,
	formSpeeds,
	hasVersatileSkill,
	isMinted,
	keepFormHelpsFaster,
	canLeaveSlotEmpty,
	mythIngredientChoices,
	mythIngredientsOf,
	picksIngredients,
	slotUnlockLevels,
	type Ribbon,
	ribbonHours,
	ribbonOf,
	ribbons,
	versatileSkillOf,
	versatileSkills,
} from "../core/box";
import { type Rating, type RatingRole, ratingRole } from "../core/rating";
import type { YieldDetail } from "../core/yield";
import pokemons, {
	type IngredientName,
	IngredientNames,
	type PokemonType,
	PokemonTypes,
} from "../vendor/pokesleep-tool/data/pokemons";
import { getMaxSkillLevel, type MainSkillName } from "../vendor/pokesleep-tool/util/MainSkill";
import type { IngredientType } from "../vendor/pokesleep-tool/util/PokemonIv";
import { getLang, type Key, natureLabel, pokemonFromLabel, pokemonLabel, skillLabel, t, typeLabel } from "./i18n";
import { buildEntryLabels, entryTooltip, formatAmount, ingredientLabel } from "./names";
import NaturePicker from "./NaturePicker";
import BoxFileImport from "./BoxFileImport";
import ScreenshotImport, { type ImportItem, warningText } from "./ScreenshotImport";
import { useStoredState } from "./storage";
import SubSkillPicker from "./SubSkillPicker";
import { PokemonIconCell } from "./PokemonIcon";
import { IngredientIcon, IngredientIcons } from "./IngredientIcons";
import { MintIcon, NatureEffects } from "./NatureEffects";
import { SubSkillIcons } from "./SubSkillIcons";
import { PencilIcon, TrashIcon } from "./icons";
import { StatGlyph } from "./SubSkillGlyph";
import RatingCell from "./RatingCell";
import RankCell from "./RankCell";
import type { Rank } from "../core/rank";
import { type BoxFilter, type Job, jobs, matchesFilter, type MintChoice, mintChoices, noFilter, toggleChoice, unlockedIngredients } from "./boxFilter";
import { TypeIcon } from "./TypeIcon";
import { comboFromIcons, mythIngredientsFromIcons } from "../ocr/combo";
import type { ScreenshotReading } from "../ocr/read";
import { learnIcon } from "./learnedIcons";

/** pokesleep-tool's Pokémon model accepts levels 1–100. */
const maxPokemonLevel = 100;
export const keyLevels = [30, 50, 60, 70, 80];

const pokemonNames = pokemons.map((p) => p.name);

/** pokesleep-tool's default skill level for a newly caught Pokémon. */
const defaultSkillLevel = (name: string) => {
	const p = pokemons.find((x) => x.name === name);
	return p ? Math.max(p.evolutionCount + 1, 1) : 1;
};

const emptyDraft = (): BoxEntry => ({
	id: "",
	pokemonName: "",
	level: 30,
	ingredient: "AAA",
	nature: "Serious",
	subSkills: {},
});

type SortBy = "added" | "dex" | "level" | "name" | "rating" | "rank";
interface BoxSort {
	by: SortBy;
	/** Opposite of the natural direction (added: oldest first; dex and name: A→Z; level, rarity, rank: highest first). */
	reversed: boolean;
}
const sortOptions: { by: SortBy; label: Key }[] = [
	{ by: "added", label: "sortAdded" },
	{ by: "dex", label: "sortDex" },
	{ by: "level", label: "sortLevel" },
	{ by: "name", label: "sortName" },
	{ by: "rating", label: "sortRating" },
	{ by: "rank", label: "sortRank" },
];

/** Position in pokesleep-tool's list: Pokédex order, with a species' forms after its base form. */
const dexOrder = new Map(pokemons.map((p, i) => [p.name, i]));

/** The box in display order. Ties keep the order the Pokémon were added; unrated Pokémon sort last by rating. */
function sortBox(
	box: BoxEntry[],
	sort: BoxSort,
	ratings: Map<string, Rating | null>,
	ranks: Map<string, Rank | null>,
): BoxEntry[] {
	const collator = new Intl.Collator(getLang());
	const dex = (e: BoxEntry) => dexOrder.get(e.pokemonName) ?? Number.MAX_SAFE_INTEGER;
	const name = (e: BoxEntry) => pokemonLabel(e.pokemonName);
	/** Share of random rolls that beat it (lower is better); unrated last. */
	const better = (e: BoxEntry) => ratings.get(e.id)?.better ?? 2;
	const ofBest = (e: BoxEntry) => ratings.get(e.id)?.ofBest ?? 0;
	const rankBetter = (e: BoxEntry) => ranks.get(e.id)?.better ?? 2;
	const rankValue = (e: BoxEntry) => ranks.get(e.id)?.value ?? 0;
	const compare: Record<SortBy, (a: BoxEntry, b: BoxEntry) => number> = {
		added: () => 0,
		dex: (a, b) => dex(a) - dex(b) || b.level - a.level,
		level: (a, b) => b.level - a.level || dex(a) - dex(b),
		name: (a, b) =>
			collator.compare(name(a), name(b)) ||
			collator.compare(a.nickname ?? "", b.nickname ?? "") ||
			b.level - a.level,
		rating: (a, b) => better(a) - better(b) || ofBest(b) - ofBest(a) || dex(a) - dex(b),
		rank: (a, b) => rankBetter(a) - rankBetter(b) || rankValue(b) - rankValue(a) || dex(a) - dex(b),
	};
	const sorted = box
		.map((e, i) => ({ e, i }))
		.sort((a, b) => compare[sort.by](a.e, b.e) || a.i - b.i)
		.map((x) => x.e);
	return sort.reversed ? sorted.reverse() : sorted;
}

/** One choice in an ingredient slot: an ingredient with its amount in that slot, or none (not chosen yet). */
interface SlotChoice<V> {
	value: V;
	ingredient?: { name: IngredientName; count: number };
}

/**
 * The ingredient pickers: a row of icons per slot (Lv1, Lv30, Lv60), each with its amount there. The chosen one
 * is named after the row (not on phones, where the level goes above the icons).
 */
function IngredientSlots<V>(props: { slots: { choices: SlotChoice<V>[]; selected: V }[]; onChoose: (slot: number, value: V) => void }) {
	const labelOf = (c: SlotChoice<V> | undefined) =>
		c?.ingredient ? `${ingredientLabel(c.ingredient.name)} ×${c.ingredient.count}` : t("ingredientNotYet");
	// A/B/C combinations have at most 3 choices a slot: phones fit all three slots on one line.
	const few = props.slots.every((s) => s.choices.length <= 4);
	return (
		<div className={few ? "field ing-slots few" : "field ing-slots"}>
			<span className="field-text">{t("ingredientsCombo")}</span>
			{props.slots.map(({ choices, selected }, slot) => {
				const level = slotUnlockLevels[slot];
				return (
					<div key={slot} className="ing-slot" role="radiogroup" aria-label={t("ingredientSlot", { level })}>
						<span className="ing-slot-level">Lv{level}</span>
						<span className="ing-slot-options">
							{choices.map((c) => (
								<button
									type="button"
									key={String(c.value)}
									role="radio"
									aria-checked={c.value === selected}
									aria-label={labelOf(c)}
									title={labelOf(c)}
									className="ing-option"
									onClick={() => props.onChoose(slot, c.value)}
								>
									{c.ingredient ? (
										<>
											<IngredientIcon name={c.ingredient.name} decorative />
											<span className="ing-option-count">×{c.ingredient.count}</span>
										</>
									) : (
										<span className="ing-option-none">—</span>
									)}
								</button>
							))}
						</span>
						<span className="ing-slot-chosen muted">{labelOf(choices.find((c) => c.value === selected))}</span>
					</div>
				);
			})}
		</div>
	);
}

/** Letters of the ingredients each slot (Lv1, Lv30, Lv60) can be, in an A/B/C combination. */
const comboLetters = [["A"], ["A", "B"], ["A", "B", "C"]] as const;

/**
 * Everyone but Mew and Darkrai: their A/B/C combination, picked slot by slot. Lv1 is always the first
 * ingredient; a letter the Pokémon doesn't have (C for one with two ingredients) shows as A, as the numbers take it.
 */
function ComboIngredients(props: { draft: BoxEntry; setDraft: (d: BoxEntry) => void }) {
	const { draft, setDraft } = props;
	const p = pokemons.find((x) => x.name === draft.pokemonName);
	if (!p) {
		return (
			<div className="field ing-slots">
				<span className="field-text">{t("ingredientsCombo")}</span>
				<span className="muted">{t("ingredientsPickPokemon")}</span>
			</div>
		);
	}
	const ingredients: Record<string, { name: IngredientName } | undefined> = { A: p.ing1, B: p.ing2, C: p.ing3 };
	const slots = comboLetters.map((letters, slot) => {
		const choices: SlotChoice<string>[] = letters.flatMap((letter) => {
			const ing = ingredients[letter];
			if (!ing || ing.name.startsWith("unknown")) return [];
			const count = (ing as unknown as Record<string, number | undefined>)[`c${slot + 1}`] ?? 0;
			return [{ value: letter, ingredient: { name: ing.name, count } }];
		});
		const letter = draft.ingredient[slot];
		return { choices, selected: choices.some((c) => c.value === letter) ? letter : "A" };
	});
	return (
		<IngredientSlots
			slots={slots}
			onChoose={(slot, letter) =>
				setDraft({ ...draft, ingredient: slots.map((s, i) => (i === slot ? letter : s.selected)).join("") as IngredientType })
			}
		/>
	);
}

/** Mew and Darkrai: each slot's own ingredient, plus "—" (not chosen) for a slot that can be empty yet. */
function MythIngredients(props: { draft: BoxEntry; setDraft: (d: BoxEntry) => void }) {
	const { draft, setDraft } = props;
	const picked = mythIngredientsOf(draft);
	const slots = mythIngredientChoices(draft.pokemonName).map((choices, slot) => ({
		selected: picked[slot],
		choices: [
			...(canLeaveSlotEmpty(draft, slot) ? [{ value: null }] : []),
			...choices.map((c) => ({ value: c.name, ingredient: c })),
		] as SlotChoice<IngredientName | null>[],
	}));
	return (
		<IngredientSlots
			slots={slots}
			onChoose={(slot, name) => setDraft({ ...draft, mythIngredients: picked.map((p, i) => (i === slot ? name : p)) })}
		/>
	);
}

export default function BoxView(props: {
	box: BoxEntry[];
	/**
	 * The box as the numbers see it: evolved, level-scaled and seeded when those options are on (same ids).
	 * The table shows the real Pokémon and marks what changed.
	 */
	adjusted: BoxEntry[];
	setBox: (box: BoxEntry[]) => void;
	details: Map<string, YieldDetail>;
	/** Whether `details` count every berry as a favorite ("Judge berries as favorites"), for the tooltip. */
	berriesAsFavorite?: boolean;
	/** Whether the pop-up with the screenshot import and the add/edit form is open (opened from the tab bar). */
	panelOpen: boolean;
	setPanelOpen: (open: boolean) => void;
	/** Each Pokémon's rarity for its role; missing while still being worked out, null if it can't be rated. */
	ratings: Map<string, Rating | null>;
	/** Each Pokémon's cross-species rank (see core/rank.ts). */
	ranks: Map<string, Rank | null>;
	/** Rank with a Neutralizing Mint, for Pokémon a mint would raise to S (the mint suggestion). */
	mintRanks: Map<string, Rank>;
	/** What each Pokémon is kept for, as its final form (the job filter). */
	roles: Map<string, RatingRole | undefined>;
}) {
	const { box, adjusted, setBox, details, berriesAsFavorite, ratings, ranks, mintRanks, roles, panelOpen, setPanelOpen } = props;
	const adjustedById = useMemo(() => new Map(adjusted.map((e) => [e.id, e])), [adjusted]);
	const [draft, setDraft] = useState<BoxEntry>(emptyDraft);
	/** What's typed in the Pokémon box (in either language); draft.pokemonName is the English name. */
	const [nameInput, setNameInput] = useState("");
	const startDraft = (entry: BoxEntry) => {
		setDraft(entry);
		setNameInput(entry.pokemonName ? pokemonLabel(entry.pokemonName) : "");
	};
	const isEditing = draft.id !== "";
	const [imports, setImports] = useState<ImportItem[]>([]);
	/** Screenshot whose reading is in the form, waiting to be checked and added. */
	const [reviewingId, setReviewingId] = useState<string | undefined>();
	const reviewing = imports.find((i) => i.id === reviewingId);
	const formRef = useRef<HTMLElement>(null);
	/** Closes the pop-up; screenshots still waiting to be checked stay for next time. */
	const closePanel = () => {
		setPanelOpen(false);
		setReviewingId(undefined);
		startDraft(emptyDraft());
	};
	useEffect(() => {
		if (!panelOpen) return;
		const onKey = (ev: KeyboardEvent) => {
			if (ev.key === "Escape") closePanel();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [panelOpen]);
	const review = (item: ImportItem | undefined) => {
		setReviewingId(item?.id);
		if (item?.reading) {
			startDraft({ ...item.reading.entry, id: "" });
			formRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
		} else {
			startDraft(emptyDraft());
		}
	};
	const labels = useMemo(() => buildEntryLabels(box), [box]);
	const [storedSort, setSort] = useStoredState<BoxSort>("pscalc.boxSort", { by: "added", reversed: false });
	const sort: BoxSort = sortOptions.some((o) => o.by === storedSort.by) ? storedSort : { by: "added", reversed: false };
	const sortRatings = sort.by === "rating" ? ratings : noRatings;
	const sortRanks = sort.by === "rank" ? ranks : noRanks;
	const sortedBox = useMemo(
		() => sortBox(box, sort, sortRatings, sortRanks),
		[box, sort.by, sort.reversed, sortRatings, sortRanks],
	);
	const [storedFilter, setFilter] = useStoredState<BoxFilter>("pscalc.boxFilter", noFilter);
	/** Ingredients some Pokémon in the box has unlocked, in the game's order: the ingredient filter's choices. */
	const ingredientChoices = useMemo(() => {
		const present = new Set(adjusted.flatMap(unlockedIngredients));
		return IngredientNames.filter((i) => present.has(i));
	}, [adjusted]);
	// Choices no longer in the box (e.g. after deleting a Pokémon) don't filter anything out.
	const filter: BoxFilter = {
		types: (storedFilter.types ?? []).filter((x) => PokemonTypes.includes(x)),
		ingredients: (storedFilter.ingredients ?? []).filter((x) => ingredientChoices.includes(x)),
		jobs: (storedFilter.jobs ?? []).filter((x) => jobs.includes(x)),
		mint: (storedFilter.mint ?? []).filter((x) => mintChoices.includes(x)),
	};
	const shownBox = sortedBox.filter((e) =>
		matchesFilter(e, adjustedById.get(e.id) ?? e, filter, roles.get(e.id), mintRanks.has(e.id)),
	);
	/** How many Pokémon each mint filter choice shows; the filter is offered once there's something to show. */
	const mintCounts: Record<MintChoice, number> = { candidate: mintRanks.size, minted: box.filter(isMinted).length };
	const showMintFilter = mintCounts.candidate + mintCounts.minted > 0 || (filter.mint?.length ?? 0) > 0;
	const validName = pokemonNames.includes(draft.pokemonName);
	const draftPokemon = pokemons.find((p) => p.name === draft.pokemonName);
	const maxSkillLevel = draftPokemon ? getMaxSkillLevel(draftPokemon.skill) : 1;
	const skillLevel = Math.min(draft.skillLevel ?? defaultSkillLevel(draft.pokemonName), maxSkillLevel);

	const save = () => {
		if (!validName) return;
		// The mint is kept only on a nature it can be used on (not after switching to a neutral one).
		// Likewise the ribbon only at a known level, and a kept form only where it's offered (helps faster).
		const saved = {
			...draft,
			skillLevel,
			mint: isMinted(draft) || undefined,
			ribbon: ribbonOf(draft),
			keepForm: (draft.keepForm && keepFormHelpsFaster(draft)) || undefined,
			// Mew and Darkrai's own ingredients, and Mew's learned skill; nothing for anyone else.
			mythIngredients: picksIngredients(draft.pokemonName) ? mythIngredientsOf(draft) : undefined,
			versatileSkill: hasVersatileSkill(draft.pokemonName) ? versatileSkillOf(draft) : undefined,
			// Their nature is always neutral.
			...(picksIngredients(draft.pokemonName) && { nature: "Serious", mint: undefined }),
		};
		if (isEditing) {
			setBox(box.map((e) => (e.id === draft.id ? saved : e)));
		} else {
			setBox([...box, { ...saved, id: crypto.randomUUID() }]);
		}
		if (reviewing) {
			// Done with this screenshot: drop it and move on to the next one that's been read. The pop-up
			// stays open while other screenshots are waiting.
			learnFromReading(reviewing.reading, draft.pokemonName);
			URL.revokeObjectURL(reviewing.url);
			const rest = imports.filter((i) => i.id !== reviewing.id);
			setImports(rest);
			review(rest.find((i) => i.status === "done"));
			if (rest.length === 0) setPanelOpen(false);
		} else {
			closePanel();
		}
	};

	const formTitle = isEditing ? t("editPokemon") : reviewing ? t("reviewPokemon") : t("addPokemon");
	return (
		<div className="box-view">
			{panelOpen && (
				<div
					className="modal-backdrop"
					onClick={(ev) => {
						if (ev.target === ev.currentTarget) closePanel();
					}}
				>
					<div className="modal" role="dialog" aria-modal="true" aria-label={formTitle}>
						<button
							type="button"
							className="secondary icon-button modal-close"
							aria-label={t("close")}
							title={t("close")}
							onClick={closePanel}
						>
							×
						</button>
						{!isEditing && (
							<ScreenshotImport
								items={imports}
								setItems={setImports}
								reviewingId={reviewingId}
								onReview={review}
							/>
						)}
						<section className="card" ref={formRef}>
							<h2>{formTitle}</h2>
							{reviewing?.reading && (
								<div className="review-note">
									<a href={reviewing.url} target="_blank" rel="noreferrer">
										<img src={reviewing.url} alt={reviewing.fileName} />
									</a>
									<div>
										<p>{t("reviewHelp")}</p>
										{reviewing.reading.warnings.length > 0 && (
											<ul className="warnings">
												{reviewing.reading.warnings.map((w) => (
													<li key={w}>{warningText(w, reviewing.reading as NonNullable<typeof reviewing.reading>)}</li>
												))}
											</ul>
										)}
									</div>
								</div>
							)}
							<div className="form-grid">
								<label>
									{t("pokemon")}
									<input
										list="pokemon-names"
										value={nameInput}
										onChange={(e) => {
											setNameInput(e.target.value);
											const name = pokemonFromLabel(e.target.value, pokemonNames) ?? e.target.value;
											// While reviewing a screenshot, the recognized ingredient icons fill in the combination.
											const combo = reviewing?.reading && comboFromIcons(name, reviewing.reading.ingredientIcons);
											// Mew and Darkrai: each slot's ingredient from the icons instead.
											const myth = reviewing?.reading && mythIngredientsFromIcons(name, draft.level, reviewing.reading.ingredientIcons);
											setDraft({
												...draft,
												pokemonName: name,
												skillLevel: undefined,
												evolveTo: undefined,
												...(combo && { ingredient: combo }),
												...(myth && { mythIngredients: myth }),
											});
										}}
										placeholder={t("typeToSearch")}
									/>
									<datalist id="pokemon-names">
										{pokemonNames.map((n) => (
											<option key={n} value={pokemonLabel(n)} />
										))}
									</datalist>
								</label>
								<label>
									<span className="field-text">{t("nicknameOptional")}</span>
									<input
										value={draft.nickname ?? ""}
										placeholder={t("nicknamePlaceholder")}
										onChange={(e) => setDraft({ ...draft, nickname: e.target.value })}
									/>
								</label>
								<div className="field">
									<label htmlFor="level-input">{t("level")}</label>
									<input
										id="level-input"
										type="number"
										min={1}
										max={maxPokemonLevel}
										value={draft.level}
										onChange={(e) =>
											setDraft({ ...draft, level: Math.min(maxPokemonLevel, Math.max(1, Number(e.target.value) || 1)) })
										}
									/>
									<div className="key-levels">
										{keyLevels.map((lv) => (
											<button
												type="button"
												key={lv}
												className={draft.level === lv ? "" : "secondary"}
												aria-pressed={draft.level === lv}
												onClick={() => setDraft({ ...draft, level: lv })}
											>
												{lv}
											</button>
										))}
									</div>
								</div>
								{/* Where the A/B/C combination was (the phone layout places the form's fields by position). */}
								{picksIngredients(draft.pokemonName) ? (
									<MythIngredients draft={draft} setDraft={setDraft} />
								) : (
									<ComboIngredients draft={draft} setDraft={setDraft} />
								)}
								<label>
									{/* Phones show just "Main skill level" (App.css); the skill is named in the box anyway. */}
									<span className="label-long">
										{draftPokemon ? t("mainSkillLevel", { skill: skillLabel(draftPokemon.skill) }) : t("mainSkillLevelNoSkill")}
									</span>
									<span className="label-short">{t("mainSkillLevelNoSkill")}</span>
									<select
										aria-label={
											draftPokemon ? t("mainSkillLevel", { skill: skillLabel(draftPokemon.skill) }) : t("mainSkillLevelNoSkill")
										}
										value={skillLevel}
										disabled={!validName}
										onChange={(e) => setDraft({ ...draft, skillLevel: Number(e.target.value) })}
									>
										{Array.from({ length: maxSkillLevel }, (_, i) => i + 1).map((lv) => (
											<option key={lv} value={lv}>
												{lv}
											</option>
										))}
									</select>
								</label>
								{hasVersatileSkill(draft.pokemonName) && (
									<label className="versatile-field">
										<span className="field-text">{t("versatileSkill")}</span>
										<select
											value={versatileSkillOf(draft)}
											onChange={(e) => setDraft({ ...draft, versatileSkill: e.target.value as MainSkillName })}
										>
											{versatileSkills.map((s) => (
												<option key={s} value={s}>
													{skillLabel(s)}
												</option>
											))}
										</select>
										<span className="muted small">{t("versatileSkillHint")}</span>
									</label>
								)}
								{evolutionChoices(draft).length > 0 && (
									<label className="evolve-field">
										{/* Phones put this beside the Pokémon, labelled just "→" (App.css). */}
										<span className="label-long">{t("evolvesInto")}</span>
										<span className="label-short" aria-hidden="true">
											→
										</span>
										<select
											aria-label={t("evolvesInto")}
											value={finalFormOf(draft) ?? ""}
											onChange={(e) => setDraft({ ...draft, evolveTo: e.target.value })}
										>
											{evolutionChoices(draft).map((name) => (
												<option key={name} value={name}>
													{pokemonLabel(name)}
													{defaultEvolution[draft.pokemonName] === name ? t("defaultSuffix") : ""}
												</option>
											))}
										</select>
										<span className="muted small">{t("evolvesIntoHint")}</span>
									</label>
								)}
								<label className="ribbon-field">
									<span className="field-text">{t("ribbon")}</span>
									<select
										value={ribbonOf(draft) ?? 0}
										onChange={(e) => setDraft({ ...draft, ribbon: (Number(e.target.value) || undefined) as Ribbon | undefined })}
									>
										<option value={0}>{t("ribbonNone")}</option>
										{ribbons.map((r) => (
											<option key={r} value={r}>
												{t("ribbonHours", { h: ribbonHours[r].toLocaleString() })}
											</option>
										))}
									</select>
									<span className="muted small">{t("ribbonHint")}</span>
								</label>
								{validName && <KeepForm draft={draft} setDraft={setDraft} />}
							</div>
							{picksIngredients(draft.pokemonName) ? (
								<div className="subskill-field">
									<span className="field-label">{t("natureFieldPlain")}</span>
									<span className="muted">{t("mythNature")}</span>
								</div>
							) : (
								<div className="subskill-field">
									<span className="field-label">{t("natureField")}</span>
									<NaturePicker value={draft.nature} onChange={(nature) => setDraft({ ...draft, nature })} />
									{canMint(draft.nature) && (
										<label className="check mint-check">
											<input
												type="checkbox"
												checked={!!draft.mint}
												onChange={(ev) => setDraft({ ...draft, mint: ev.target.checked })}
											/>
											<MintIcon />
											{t("mintUsed")}
											<span className="muted small">{t("mintUsedHint")}</span>
										</label>
									)}
								</div>
							)}
							<div className="subskill-field">
								<span className="field-label">{t("subskillsField")}</span>
								<SubSkillPicker value={draft.subSkills} onChange={(subSkills) => setDraft({ ...draft, subSkills })} />
							</div>
							<div className="actions">
								<button type="button" onClick={save} disabled={!validName}>
									{isEditing ? t("saveChanges") : t("addToBox")}
								</button>
								<button type="button" className="secondary" onClick={closePanel}>
									{t("cancel")}
								</button>
							</div>
						</section>
						{/* Many at once, from another site's box export. */}
						{!isEditing && <BoxFileImport box={box} setBox={setBox} />}
					</div>
				</div>
			)}

			<section className="card box-list">
				<div className="box-header">
					<h2>{t("yourBox")}</h2>
					{box.length > 1 && (
						<div className="box-sort">
							<label>
								{t("sortBy")}{" "}
								<select value={sort.by} onChange={(e) => setSort({ by: e.target.value as SortBy, reversed: false })}>
									{sortOptions.map((o) => (
										<option key={o.by} value={o.by}>
											{t(o.label)}
										</option>
									))}
								</select>
							</label>
							<button
								type="button"
								className="secondary"
								aria-pressed={sort.reversed}
								title={t("sortReverse")}
								aria-label={t("sortReverse")}
								onClick={() => setSort({ ...sort, reversed: !sort.reversed })}
							>
								⇅
							</button>
						</div>
					)}
				</div>
				{box.length > 0 && (
					<div className="box-filters">
						<FilterRow
							label={t("filterJob")}
							choices={jobs}
							selected={filter.jobs}
							onChange={(selected) => setFilter({ ...filter, jobs: selected })}
							name={(job: Job) => t(jobLabels[job])}
							icon={(job: Job) => <span className="filter-text">{t(jobLabels[job])}</span>}
						/>
						<FilterRow
							label={t("filterType")}
							choices={PokemonTypes}
							selected={filter.types}
							onChange={(types) => setFilter({ ...filter, types })}
							name={typeLabel}
							icon={(type: PokemonType) => <TypeIcon type={type} decorative />}
						/>
						<FilterRow
							label={t("filterIngredient")}
							shortLabel={t("filterIngredientShort")}
							choices={ingredientChoices}
							selected={filter.ingredients}
							onChange={(ingredients) => setFilter({ ...filter, ingredients })}
							name={ingredientLabel}
							icon={(ing: IngredientName) => <IngredientIcon name={ing} decorative />}
						/>
						{showMintFilter && (
							<FilterRow
								label={t("filterMint")}
								// Only choices with something to show (or still selected).
								choices={mintChoices.filter((c) => mintCounts[c] > 0 || filter.mint?.includes(c))}
								selected={filter.mint ?? []}
								onChange={(mint) => setFilter({ ...filter, mint })}
								name={(c: MintChoice) => t(mintChoiceLabels[c], { n: mintCounts[c] })}
								icon={(c: MintChoice) => (
									<span className="filter-text">
										<MintIcon /> {t(mintChoiceLabels[c], { n: mintCounts[c] })}
									</span>
								)}
							/>
						)}
						{shownBox.length < box.length && (
							<p className="muted small">{t("filterShowing", { n: shownBox.length, total: box.length })}</p>
						)}
					</div>
				)}
				{box.length === 0 ? (
					<p className="muted">{t("emptyBox")}</p>
				) : shownBox.length === 0 ? (
					<p className="muted">{t("noMatches")}</p>
				) : (
					<div className="box-table-scroll">
						<table className="stack box-table">
							{/* Fixed column widths on wider screens (App.css), whatever the settings, language and window. */}
							<colgroup>
								<col className="col-icon" />
								<col className="col-pokemon" />
								<col className="col-lv" />
								<col className="col-skill-lv" />
								<col className="col-nature" />
								<col className="col-subskills" />
								<col className="col-rating" />
								<col className="col-rating" />
								<col className="col-yield" />
								<col className="col-actions" />
							</colgroup>
							<thead>
								<tr>
									<th className="icon-cell" />
									<th>{t("pokemon")}</th>
									{/* Classes only shape the phone cards (App.css): "nolabel" hides the label, "line" gets its own line, "brief" shows just the grade. */}
									<th>{t("colLv")}</th>
									<th data-short={t("colSkillLvShort")}>{t("colSkillLv")}</th>
									<th className="nolabel">{t("colNature")}</th>
									<th className="nolabel">{t("colSubskills")}</th>
									<th className="brief">{t("colRating")}</th>
									<th>{t("colRank")}</th>
									<th className="line nolabel yield">{t("colIngPerDay")}</th>
									<th />
								</tr>
							</thead>
							<tbody>
								{shownBox.map((e) => {
									const a = adjustedById.get(e.id) ?? e;
									return (
									<tr key={e.id}>
										<PokemonIconCell name={e.pokemonName} />
										<td title={entryTooltip(e)}>
											{e.nickname?.trim() ? (
												<>
													{e.nickname.trim()}
													<div className="muted small">{pokemonLabel(e.pokemonName)}</div>
												</>
											) : (
												pokemonLabel(e.pokemonName)
											)}
											{duplicateNumber(labels.get(e.id)) && <span className="tag">{duplicateNumber(labels.get(e.id))}</span>}
											{ribbonOf(e) && (
												<div className="muted small ribbon-tag">{t("ribbonHours", { h: ribbonHours[ribbonOf(e) as Ribbon].toLocaleString() })}</div>
											)}
											{e.keepForm ? (
												<div className="muted small" title={t("keepFormTitle")}>
													{t("keptForm")}
												</div>
											) : evolutionChoices(e).length > 0 ? (
												// A branching line: what it's counted as when evolved, a tap away from changing it.
												<div className="muted small">
													<button
														type="button"
														className="evolve-tag"
														title={t("evolvesIntoChange")}
														onClick={() => {
															setReviewingId(undefined);
															startDraft(e);
															setPanelOpen(true);
														}}
													>
														→ {pokemonLabel(finalFormOf(e) ?? e.pokemonName)}
													</button>
												</div>
											) : (
												a.evolvedFrom && (
													<div className="muted small" title={t("finalEvolution")}>
														→ {pokemonLabel(a.pokemonName)}
													</div>
												)
											)}
											<div>
												<IngredientIcons entry={a} />
											</div>
										</td>
										<td>{a.scaledFrom !== undefined ? `${e.level}→${a.level}` : e.level}</td>
										<td>
											{a.skillLevel !== e.skillLevel
												? `${e.skillLevel ?? defaultSkillLevel(e.pokemonName)}→${a.skillLevel}`
												: (e.skillLevel ?? "–")}
										</td>
										<td>
											{natureLabel(e.nature)}
											<div>
												<NatureEffects nature={e.nature} minted={isMinted(e)} />
											</div>
										</td>
										<td>
											<SubSkillIcons entry={a} />
										</td>
										<td>
											<RatingCell rating={ratings.get(e.id)} />
										</td>
										<td>
											<RankCell rank={ranks.get(e.id)} mint={mintRanks.get(e.id)} nature={e.nature} />
										</td>
										<td>
											<YieldSummary detail={details.get(e.id)} pokemonName={a.pokemonName} berriesAsFavorite={berriesAsFavorite} />
										</td>
										<td className="row-actions">
											<button
												type="button"
												className="secondary icon-button"
												aria-label={t("edit")}
												title={t("edit")}
												onClick={() => {
													setReviewingId(undefined);
													startDraft(e);
													setPanelOpen(true);
												}}
											>
												<PencilIcon />
											</button>
											<button
												type="button"
												className="danger icon-button"
												aria-label={t("delete")}
												title={t("delete")}
												onClick={() => {
													setBox(box.filter((x) => x.id !== e.id));
													if (draft.id === e.id) startDraft(emptyDraft());
												}}
											>
												<TrashIcon />
											</button>
										</td>
									</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				)}
			</section>
		</div>
	);
}

const noRatings = new Map<string, Rating | null>();
const noRanks = new Map<string, Rank | null>();

/**
 * Once a screenshot's reading is confirmed as `pokemonName`, its icon is learned for that Pokémon unless the
 * icon was already recognized as it (or a form sharing its name). The OCR module is loaded by then.
 */
function learnFromReading(reading: ScreenshotReading | undefined, pokemonName: string) {
	const icon = reading?.pokemonIcon;
	if (!icon || !pokemonName) return;
	void import("../ocr/read").then(({ formsSharingName }) => {
		if (reading.iconPokemon && formsSharingName(reading.iconPokemon).includes(pokemonName)) return;
		learnIcon(pokemonName, icon);
	});
}

/**
 * A row of icon buttons filtering the box. With none selected everything is shown; the first click shows
 * only that choice, more clicks add or remove choices, and "All" clears them.
 */
function FilterRow<T extends string>(props: {
	label: string;
	/** A shorter label for phones (App.css), e.g. "Ingredients" for "Ingredients (unlocked)". */
	shortLabel?: string;
	choices: readonly T[];
	selected: T[];
	onChange: (selected: T[]) => void;
	name: (choice: T) => string;
	icon: (choice: T) => ReactNode;
}) {
	const { label, shortLabel, choices, selected, onChange, name, icon } = props;
	const all = selected.length === 0;
	return (
		<div className="filter-row" role="group" aria-label={label} title={t("filterHelp")}>
			{shortLabel ? (
				<span className="field-label">
					<span className="label-long">{label}</span>
					<span className="label-short">{shortLabel}</span>
				</span>
			) : (
				<span className="field-label">{label}</span>
			)}
			<button type="button" className={all ? "filter-all" : "filter-all secondary"} aria-pressed={all} onClick={() => onChange([])}>
				{t("filterAll")}
			</button>
			{choices.map((c) => {
				const on = selected.includes(c);
				return (
					<button
						type="button"
						key={c}
						className={`filter-choice${on ? " selected" : all ? "" : " dim"}`}
						aria-pressed={on}
						aria-label={name(c)}
						title={name(c)}
						onClick={() => onChange(toggleChoice(selected, c))}
					>
						{icon(c)}
					</button>
				);
			})}
		</div>
	);
}

const mintChoiceLabels: Record<MintChoice, "filterMintCandidate" | "filterMinted"> = {
	candidate: "filterMintCandidate",
	minted: "filterMinted",
};

const jobLabels: Record<Job, "jobStrength" | "jobIngredients" | "jobSkill"> = {
	strength: "jobStrength",
	ingredients: "jobIngredients",
	skill: "jobSkill",
};

const specialtyByName = new Map(pokemons.map((p) => [p.name, p.specialty]));
const skillByName = new Map(pokemons.map((p) => [p.name, p.skill]));

/**
 * What a Pokémon produces per day, for what it's kept for (its rating role): strength and skill triggers for a
 * strength Pokémon, skill triggers (and what they give) for a support or hybrid one; nothing extra for an
 * ingredient Pokémon, whose skill's ingredients are in the ingredients below.
 */
function SpecialtySummary(props: { detail: YieldDetail; pokemonName: string; berriesAsFavorite?: boolean }) {
	const { detail } = props;
	const role = ratingRole(specialtyByName.get(props.pokemonName) ?? "", detail);
	if (role === "ingredients") return null;
	const whole = (n: number) => new Intl.NumberFormat(getLang(), { maximumFractionDigits: 0 }).format(n);
	const triggers = new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1 }).format(detail.skillsPerDay);
	// What the skill gives, where it has a unit worth showing.
	const skill = skillByName.get(props.pokemonName) ?? "";
	const gives = detail.heal
		? t("prodEnergy", { n: whole(detail.skillValue) })
		: detail.tasty
			? // From the Extra Tasty part itself: Bulk Up's skill value is its ingredients.
				t("prodTasty", { n: whole(detail.tasty.perTrigger * detail.tasty.triggersPerDay) })
			: skill.startsWith("Dream Shard")
				? t("prodShards", { n: whole(detail.skillValue) })
				: "";
	const strength = detail.berryStrength + detail.skillStrength;
	// Phones show the compact forms (App.css): "26K" instead of "26,245", the skill icon instead of "Skill".
	const compact = new Intl.NumberFormat(getLang(), { notation: "compact", maximumFractionDigits: 1 }).format(strength);
	return (
		<>
			{role === "strength" && (
				<div
					className="prod"
					title={`${t("prodStrengthTitle", { n: whole(strength) })}${props.berriesAsFavorite ? `\n${t("prodStrengthFavorite")}` : ""}`}
				>
					{t("prodStrength")} <span className="prod-full">{whole(strength)}</span>
					<span className="prod-compact" aria-hidden="true">
						{compact}
					</span>
				</div>
			)}
			<div className="prod" title={t("prodSkillsTitle", { n: triggers })}>
				<span className="prod-full">{t("prodSkills")} </span>
				<StatGlyph stat="Main skill chance" className="stat-icon prod-compact" />×{triggers}
				{gives && role !== "strength" && <span className="muted"> {gives}</span>}
			</div>
		</>
	);
}

/**
 * The Pokémon's productivity per day: its specialty's numbers ({@link SpecialtySummary}), then help
 * ingredients, then skill-only ingredients, e.g. "Soft Potato 16 (+3.1 skill)".
 */
function YieldSummary(props: { detail: YieldDetail | undefined; pokemonName: string; berriesAsFavorite?: boolean }) {
	const detail = props.detail;
	if (!detail) return null;
	const help = Object.entries(detail.help) as [IngredientName, number][];
	// Skills spreading over many kinds (Ingredient Magnet) would list them all: those only count where
	// they add to an ingredient the Pokémon gathers anyway.
	const skillKinds = Object.keys(detail.skill).length;
	return (
		<>
			<SpecialtySummary detail={detail} pokemonName={props.pokemonName} berriesAsFavorite={props.berriesAsFavorite} />
			{help.map(([ing, n]) => {
				const fromSkill = detail.skill[ing] ?? 0;
				return (
					<div key={ing}>
						<IngredientIcon name={ing} /> {formatAmount(n + fromSkill)}
						{fromSkill > 0 && <span className="muted"> {t("inclFromSkill", { n: formatAmount(fromSkill) })}</span>}
					</div>
				);
			})}
			{skillKinds <= 5 &&
				(Object.entries(detail.skill) as [IngredientName, number][])
					.filter(([ing]) => !(ing in detail.help))
					.map(([ing, n]) => (
						<div key={ing}>
							<IngredientIcon name={ing} /> {formatAmount(n)} <span className="muted">{t("fromSkill")}</span>
						</div>
					))}
		</>
	);
}

/** "#2" if the label was numbered because of an identical entry, otherwise undefined. */
function duplicateNumber(label: string | undefined): string | undefined {
	return label?.match(/ (#\d+)$/)?.[1];
}

/** m:ss of a helping time in seconds. */
function minutes(seconds: number): string {
	const s = Math.round(seconds);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * "Keep as Chansey", so Final evolution leaves it as it is: offered only when its ribbon makes it help faster
 * than its final form, with both helping times to weigh against the evolved form's bigger bag and skill level.
 */
function KeepForm(props: { draft: BoxEntry; setDraft: (e: BoxEntry) => void }) {
	const { draft, setDraft } = props;
	const speeds = formSpeeds(draft);
	if (!speeds || speeds.current >= speeds.final) return null;
	const name = pokemonLabel(draft.pokemonName);
	const final = pokemonLabel(speeds.finalName);
	return (
		<label className="check keep-form">
			<input type="checkbox" checked={!!draft.keepForm} onChange={(e) => setDraft({ ...draft, keepForm: e.target.checked })} />
			{t("keepForm", { name })}
			<span className="muted small">{t("keepFormHint", { final })}</span>
			<span className="muted small keep-form-speeds">
				{t("keepFormSpeeds", { a: minutes(speeds.current), name, b: minutes(speeds.final), final })}
			</span>
		</label>
	);
}
