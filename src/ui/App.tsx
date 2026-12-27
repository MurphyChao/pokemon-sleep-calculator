import { useEffect, useMemo, useState } from "react";
import { type BoxEntry, canMint, evolveToFinal, forRating, isMinted, maxMainSkill, maxSubSkillSeeds, scaleLevels } from "../core/box";
import { eventDishMultiplier, eventKey, eventPotMultiplier } from "../core/event";
import { type EnergyTabInput, energyTabKey, energyYields, soloDetails } from "../core/energyTab";
import { useEnergyWarmup } from "./useEnergyWarmup";
import { EventBonusSetting } from "./EventBonus";
import {
	defaultYieldOptions,
	favoritesKeyOf,
	type IngredientYield,
	type YieldOptions,
} from "../core/yield";
import BoxView, { keyLevels } from "./BoxView";
import CookingLogView from "./CookingLogView";
import type { TastySource } from "../core/tasty";
import DishCard, { useDish } from "./DishCard";
import EnergyView, { defaultEnergySettings, EnergySettingsCard, type EnergySettings } from "./EnergyView";
import { type Key, type Lang, languages, setLang, t } from "./i18n";
import SolverView from "./SolverView";
import { useStoredState } from "./storage";
import { type Theme, themes, useTheme } from "./theme";
import SyncControl from "./SyncControl";
import { useRatings } from "./useRatings";
import { mintWorthIt, type Rank, type RankCategory, rankEntry, rankEntryJob, rankSettingsKey } from "../core/rank";
import {
	bestAcrossLevels,
	defaultRatingLevel,
	judgedStrength,
	judgesAsFavorite,
	type Rating,
	type RatingLevel,
	type RatingRole,
	ratingChoiceOf,
	ratingHelpersOf,
	ratingLevels,
	maxRatingHelpers,
} from "../core/rating";
import { useRankTables } from "./useRankTables";
import { entryResultKey, storedResults } from "./storedResults";

type Tab = "box" | "slots" | "energy" | "cooking";

/** A stable empty box, so hooks keyed on the box don't rerun every render. */
const noEntries: BoxEntry[] = [];
/**
 * Each Pokémon's rank by settings, mint and the entry (normal and minted, at each level judged at): kept in
 * the browser, so the box doesn't rank every Pokémon again on each visit or change.
 */
const storedRanks = storedResults<Rank | null>("pscalc-ranks", 2000);


const tabs: { tab: Tab; label: Key }[] = [
	{ tab: "energy", label: "tabEnergy" },
	{ tab: "slots", label: "tabSlots" },
	{ tab: "cooking", label: "tabCooking" },
];

/** The theme button's icon and label for each theme; a click moves on to the next one. */
const themeIcons: Record<Theme, string> = { auto: "◐", light: "☀", dark: "☾" };
const themeLabels: Record<Theme, "themeAuto" | "themeLight" | "themeDark"> = {
	auto: "themeAuto",
	light: "themeLight",
	dark: "themeDark",
};

export default function App() {
	const [tab, setTab] = useState<Tab>("box");
	/** The Box tab's pop-up with the screenshot import and the add/edit form. */
	const [addOpen, setAddOpen] = useState(false);
	/** Phones only: the settings are folded away behind a button (always shown on wider screens). */
	const [settingsOpen, setSettingsOpen] = useState(false);
	/** Phones fold the settings' explanations away until asked for (wider screens always show them). */
	const [settingsHelp, setSettingsHelp] = useState(false);
	const [storedLang, setStoredLang] = useStoredState<Lang>("pscalc.lang", "en");
	const [theme, setTheme] = useTheme();
	const lang: Lang = languages.some((l) => l.lang === storedLang) ? storedLang : "en";
	// Text helpers read the language from a module-level value; the page below is re-mounted when it changes.
	setLang(lang);
	useEffect(() => {
		document.title = t("pageTitle");
		document.documentElement.lang = lang;
	}, [lang]);
	const [box, setBox] = useStoredState<BoxEntry[]>("pscalc.box.v1", []);
	const [storedOptions, setOptions] = useStoredState<YieldOptions>("pscalc.yieldOptions", defaultYieldOptions);
	const options = { ...defaultYieldOptions, ...storedOptions };
	const [storedEnergy, setEnergy] = useStoredState<EnergySettings>("pscalc.energySettings", defaultEnergySettings);
	const energy = { ...defaultEnergySettings, ...storedEnergy };
	const dish = useDish();
	/** Solvers only: Pokémon below this level are treated as this level (null = off). */
	const [levelScale, setLevelScale] = useStoredState<number | null>("pscalc.levelScale", null);
	/** Solvers only: evolve every Pokémon to its final form. */
	const [finalEvolution, setFinalEvolution] = useStoredState("pscalc.finalEvolution", false);
	/** Solvers only: upgrade unlocked subskills with Sub Skill Seeds as far as they go. */
	const [subSkillSeeds, setSubSkillSeeds] = useStoredState("pscalc.maxSubSkillSeeds", false);
	/** Every Pokémon's main skill at its maximum level. */
	const [mainSkillMaxed, setMainSkillMaxed] = useStoredState("pscalc.maxMainSkill", false);
	// Seeds come last: which subskill slots are unlocked depends on the (scaled) level; the main skill is
	// maxed after evolving, for the evolved skill's maximum.
	const solverBox = useMemo(
		() =>
			maxMainSkill(
				maxSubSkillSeeds(scaleLevels(evolveToFinal(box, finalEvolution), levelScale), subSkillSeeds),
				mainSkillMaxed,
			),
		[box, finalEvolution, levelScale, subSkillSeeds, mainSkillMaxed],
	);
	/** The box the numbers below are computed for, on every tab: evolved, level-scaled and seeded if on. */
	const mathBox = solverBox;

	/**
	 * Every Pokémon's yields with these settings: on its own (`details`), with teammates' Helping Bonus
	 * (`helpedDetail`), and with simulated energy healed by the team's healers (`healedDetail`); cached.
	 */
	const boxYields = useMemo(
		() => energyYields(mathBox, options, energy),
		[
			mathBox,
			options.inventoryLimit,
			options.campTicket,
			options.energy,
			options.sleepScore,
			eventKey(options),
			JSON.stringify(favoritesKeyOf(energy)),
			energy.fieldBonus,
		],
	);
	const { details, helpedDetail, healedDetail } = boxYields;
	/**
	 * The Box's Productivity / day: as Rarity and Rank judge berries, so with "Judge berries as favorites" on
	 * every Pokémon's berry counts as a favorite (the solvers keep this week's favorites, `details`). Only
	 * worked out while the Box is shown, and only when it differs.
	 */
	const boxStrength = judgedStrength(energy, options);
	const boxDetailsDiffer = tab === "box" && JSON.stringify(favoritesKeyOf(boxStrength)) !== JSON.stringify(favoritesKeyOf(energy));
	const boxDetails = useMemo(
		() => (boxDetailsDiffer ? soloDetails(mathBox, options, boxStrength) : details),
		[boxDetailsDiffer, details, mathBox, options.inventoryLimit, options.campTicket, options.energy, options.sleepScore, eventKey(options), energy.fieldBonus],
	);
	/** The energy solver's pins and exclusions (here, so the background warm-up works out the same team). */
	const [pinnedRaw, setPinned] = useStoredState<string[]>("pscalc.energy.pinned", []);
	const [excludedRaw, setExcluded] = useStoredState<string[]>("pscalc.energy.excluded", []);
	const mathIds = new Set(mathBox.map((e) => e.id));
	const pinned = pinnedRaw.filter((id) => mathIds.has(id));
	const excluded = excludedRaw.filter((id) => mathIds.has(id) && !pinned.includes(id));
	const dishMultiplier = eventDishMultiplier(options);
	/** What the energy solver works out from, and its cache key (see core/energyTab.ts). */
	const energyInput: EnergyTabInput = {
		box: mathBox,
		options,
		strength: energy,
		recipe: dish.recipe,
		recipeLevel: energy.recipeLevel,
		dishMultiplier,
		pinned,
		excluded,
	};
	const energyKey = useMemo(() => energyTabKey(energyInput), [
		mathBox,
		rankSettingsKey(options, energy),
		// Not in the rank's key (Rank counts every berry as a favorite), but the solver uses the user's.
		JSON.stringify(favoritesKeyOf(energy)),
		dish.recipe.id,
		energy.recipeLevel,
		dishMultiplier,
		pinned.join(","),
		excluded.join(","),
	]);
	// Worked out ahead in the background while another tab is shown, so opening the energy solver is instant.
	useEnergyWarmup(energyInput, energyKey, tab !== "energy");
	/** Box tab only (benches show the rank): each Pokémon's rarity among rolls of its species. */
	/**
	 * Rarity and rank always judge a Pokémon as its final form (and with Sub Skill Seeds, which they apply
	 * themselves), whatever the Final evolution option or a kept form, so they say how good it can become; and
	 * without its Good-Night Ribbon, which is earned by sleeping with it, not born with it.
	 */
	const ratedBox = useMemo(() => forRating(mathBox), [mathBox]);
	/**
	 * Rarity and Rank are judged at the chosen level, or with "Best" at each of Lv60, 70 and 80, showing the best
	 * (see bestAcrossLevels). Each level has its own ratings and rank tables, worked out only while in use.
	 */
	const ratingChoice = ratingChoiceOf(options);
	const inUse = (level: RatingLevel) => ratingChoice === level || ratingChoice === "best";
	const optionsAt = (level: RatingLevel): YieldOptions => ({ ...options, ratingLevel: level });
	const ratings60 = useRatings(tab === "box" && inUse(60) ? ratedBox : noEntries, optionsAt(60), energy);
	const ratings70 = useRatings(tab === "box" && inUse(70) ? ratedBox : noEntries, optionsAt(70), energy);
	const ratings80 = useRatings(tab === "box" && inUse(80) ? ratedBox : noEntries, optionsAt(80), energy);
	const ratingsAt: Record<RatingLevel, Map<string, Rating | null>> = { 60: ratings60, 70: ratings70, 80: ratings80 };
	const ratings = useMemo(() => {
		if (ratingChoice !== "best") return ratingsAt[ratingChoice];
		const map = new Map<string, Rating | null>();
		for (const e of ratedBox) {
			const best = bestAcrossLevels(ratingLevels.map((l) => ratingsAt[l].get(e.id)));
			if (best !== undefined) map.set(e.id, best);
		}
		return map;
	}, [ratingChoice, ratedBox, ratings60, ratings70, ratings80]);
	const rankKey = rankSettingsKey(options, energy);
	/** The level the jobs below are worked out at: the chosen one (what a Pokémon is ranked in doesn't depend on it). */
	const jobLevel = ratingChoice === "best" ? defaultRatingLevel : ratingChoice;
	/**
	 * What each Pokémon is kept for, as its final form (the Box's job filter), and the categories it's ranked in
	 * with these settings (they decide which tables are needed).
	 */
	const jobsById = useMemo(() => {
		const map = new Map<string, { role?: RatingRole; categories: RankCategory[] }>();
		for (const e of ratedBox) {
			try {
				map.set(e.id, rankEntryJob(e, optionsAt(jobLevel), energy));
			} catch {
				map.set(e.id, { categories: [] });
			}
		}
		return map;
	}, [ratedBox, rankKey, jobLevel]);
	const rankCategoriesById = useMemo(
		() => new Map([...jobsById].map(([id, job]) => [id, job.categories])),
		[jobsById],
	);
	const rolesById = useMemo(() => new Map([...jobsById].map(([id, job]) => [id, job.role])), [jobsById]);
	const neededRankCategories = useMemo(() => [...rankCategoriesById.values()].flat(), [rankCategoriesById]);
	/** Each level's rank tables: shipped for the defaults, otherwise built as the box needs them; none for a level not in use. */
	const noCategories = useMemo<RankCategory[]>(() => [], []);
	const tables60 = useRankTables(optionsAt(60), energy, inUse(60) ? neededRankCategories : noCategories);
	const tables70 = useRankTables(optionsAt(70), energy, inUse(70) ? neededRankCategories : noCategories);
	const tables80 = useRankTables(optionsAt(80), energy, inUse(80) ? neededRankCategories : noCategories);
	const tablesAt: Record<RatingLevel, typeof tables60> = { 60: tables60, 70: tables70, 80: tables80 };
	/**
	 * Each Pokémon's cross-species rank at a level with these settings (and with a mint, for the suggestion);
	 * missing while one of its tables is being built (or loaded), null if it can't be ranked.
	 */
	const ranksAt = (level: RatingLevel, mint: boolean) => {
		const tables = tablesAt[level];
		const map = new Map<string, Rank | null>();
		if (!inUse(level)) return map;
		const settingsKey = rankSettingsKey(optionsAt(level), energy);
		for (const e of ratedBox) {
			if (mint && (!canMint(e.nature) || isMinted(e))) continue;
			// Saved by an earlier visit or render: shown at once, even before the tables are loaded.
			const key = JSON.stringify([settingsKey, mint, ...entryResultKey(e)]);
			if (storedRanks.has(key)) {
				map.set(e.id, storedRanks.get(key) ?? null);
				continue;
			}
			if (!tables || rankCategoriesById.get(e.id)?.some((c) => tables.pending.has(c))) continue;
			let rank: Rank | null;
			try {
				rank = rankEntry(mint ? { ...e, mint: true } : e, tables.tables, optionsAt(level), energy) ?? null;
			} catch {
				rank = null;
			}
			storedRanks.set(key, rank);
			map.set(e.id, rank);
		}
		return map;
	};
	const pick = (byLevel: Record<RatingLevel, Map<string, Rank | null>>) => {
		if (ratingChoice !== "best") return byLevel[ratingChoice];
		const map = new Map<string, Rank | null>();
		for (const e of ratedBox) {
			const best = bestAcrossLevels(ratingLevels.map((l) => byLevel[l].get(e.id)));
			if (best !== undefined) map.set(e.id, best);
		}
		return map;
	};
	const ranks = useMemo(
		() => pick({ 60: ranksAt(60, false), 70: ranksAt(70, false), 80: ranksAt(80, false) }),
		[ratingChoice, ratedBox, tables60, tables70, tables80, rankCategoriesById],
	);
	/**
	 * Mint suggestions: for each Pokémon whose nature has effects and isn't minted, its rank with a Neutralizing
	 * Mint when that's worth it (S, and at least halving its top %; see mintWorthIt). With "Best", the best rank
	 * minted against the best rank now.
	 */
	const mintRanks = useMemo(() => {
		const minted = pick({ 60: ranksAt(60, true), 70: ranksAt(70, true), 80: ranksAt(80, true) });
		const map = new Map<string, Rank>();
		for (const [id, m] of minted) {
			const now = ranks.get(id);
			if (now && m && mintWorthIt(now, m)) map.set(id, m);
		}
		return map;
	}, [ranks]);
	const yields = useMemo(
		() => new Map<string, IngredientYield>([...details].map(([id, d]) => [id, d.total])),
		[details],
	);
	const tasty = useMemo(
		() =>
			new Map<string, TastySource>(
				[...details].flatMap(([id, d]) => (d.tasty ? [[id, d.tasty] as [string, TastySource]] : [])),
			),
		[details],
	);

	return (
		<div className={tab === "box" ? "app wide" : "app"} key={lang} lang={lang}>
			<header>
				<div className="title-row">
					<h1>{t("appTitle")}</h1>
					<div className="header-tools">
						<SyncControl />
						<button
							type="button"
							className="secondary theme-toggle"
							title={t("themeTitle", { theme: t(themeLabels[theme]) })}
							aria-label={t("themeTitle", { theme: t(themeLabels[theme]) })}
							onClick={() => setTheme(themes[(themes.indexOf(theme) + 1) % themes.length])}
						>
							<span aria-hidden="true">{themeIcons[theme]}</span>
						</button>
						<label className="language">
						<span className="muted small">{t("language")}</span>
						<select value={lang} onChange={(e) => setStoredLang(e.target.value as Lang)}>
							{languages.map((l) => (
								<option key={l.lang} value={l.lang}>
									{l.label}
								</option>
							))}
						</select>
						</label>
					</div>
				</div>
				<p className="subtitle">{t("subtitle")}</p>
				<nav>
					<button type="button" className={tab === "box" ? "active" : ""} onClick={() => setTab("box")}>
						{t("tabBox", { n: box.length })}
					</button>
					{tabs.map((x) => (
						<button
							type="button"
							key={x.tab}
							className={tab === x.tab ? "active" : ""}
							onClick={() => setTab(x.tab)}
						>
							{t(x.label)}
						</button>
					))}
					<button
						type="button"
						className="nav-add"
						onClick={() => {
							setTab("box");
							setAddOpen(true);
						}}
					>
						<span className="label-long">{t("addPokemonButton")}</span>
						<span className="label-short" aria-hidden="true">
							{t("addPokemonShort")}
						</span>
					</button>
				</nav>
				{/* The settings are the solvers' and the box's: not shown on the cooking log. */}
				{tab !== "cooking" && (
					<>
						<button
							type="button"
							className="secondary settings-toggle"
							aria-label={t("settings")}
							aria-expanded={settingsOpen}
							aria-controls="settings-bar"
							onClick={() => setSettingsOpen(!settingsOpen)}
						>
							⚙ <span className="settings-label">{t("settings")}</span> {settingsOpen ? "▴" : "▾"}
						</button>
						<div
							id="settings-bar"
							className={`settings-bar${settingsOpen ? "" : " collapsed"}${settingsHelp ? " show-help" : ""}`}
						>
							<label className="check">
								<input
									type="checkbox"
									checked={options.inventoryLimit}
									onChange={(e) => setOptions({ ...options, inventoryLimit: e.target.checked })}
								/>
								{t("inventoryLimit")}
								<span className="muted small">{t("inventoryLimitHint")}</span>
							</label>
							<label className="check">
								<input
									type="checkbox"
									checked={options.campTicket}
									onChange={(e) => setOptions({ ...options, campTicket: e.target.checked })}
								/>
								{t("campTicket")}
								<span className="muted small">{t("campTicketHint")}</span>
							</label>
							<label className="check">
								{t("energy")}
								<select
									value={options.energy}
									onChange={(e) => setOptions({ ...options, energy: e.target.value as YieldOptions["energy"] })}
								>
									<option value="full">{t("energyFull")}</option>
									<option value="simulated">{t("energySimulated")}</option>
								</select>
							</label>
							<label className="check">
								{t("sleepScore")}
								<input
									type="number"
									min={0}
									max={100}
									className="narrow"
									value={options.sleepScore}
									onChange={(e) =>
										setOptions({
											...options,
											sleepScore: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))),
										})
									}
								/>
								<span className="muted small">{t("sleepScoreHint")}</span>
							</label>
							{/* The box's what-ifs, on one row (phones: in the grid like the rest); full explanations in the tooltips. */}
							<div className="settings-row">
								<label className="check" title={t("maxMainSkillTitle")}>
									<input
										type="checkbox"
										checked={mainSkillMaxed}
										onChange={(e) => setMainSkillMaxed(e.target.checked)}
									/>
									{t("maxMainSkill")}
									<span className="muted small">{t("maxMainSkillHint")}</span>
								</label>
								<label className="check" title={t("maxSubSkillSeedsTitle")}>
									<input
										type="checkbox"
										checked={subSkillSeeds}
										onChange={(e) => setSubSkillSeeds(e.target.checked)}
									/>
									{t("maxSubSkillSeeds")}
									<span className="muted small">{t("maxSubSkillSeedsHint")}</span>
								</label>
								<label className="check" title={t("finalEvolutionTitle")}>
									<input
										type="checkbox"
										checked={finalEvolution}
										onChange={(e) => setFinalEvolution(e.target.checked)}
									/>
									{t("finalEvolution")}
									<span className="muted small">{t("finalEvolutionHint")}</span>
								</label>
							</div>
							<div className="check level-scale" role="group" aria-labelledby="level-scale-label">
								<label id="level-scale-label" htmlFor="level-scale-input">
									{t("levelScaling")}
								</label>
								<input
									id="level-scale-input"
									type="number"
									min={1}
									max={100}
									className="narrow"
									placeholder={t("levelScalingOff")}
									value={levelScale ?? ""}
									onChange={(e) => {
										const v = Math.round(Number(e.target.value));
										setLevelScale(e.target.value === "" || !v || v <= 1 ? null : Math.min(100, v));
									}}
								/>
								<div className="key-levels">
									<button
										type="button"
										className={levelScale === null ? "" : "secondary"}
										aria-pressed={levelScale === null}
										onClick={() => setLevelScale(null)}
									>
										{t("levelScalingOff")}
									</button>
									{keyLevels.map((lv) => (
										<button
											type="button"
											key={lv}
											className={levelScale === lv ? "" : "secondary"}
											aria-pressed={levelScale === lv}
											onClick={() => setLevelScale(lv)}
										>
											{lv}
										</button>
									))}
								</div>
								<span className="muted small">{t("levelScalingHint")}</span>
							</div>
							<div className="check rating-level" role="group" aria-labelledby="rating-level-label">
							<span id="rating-level-label">{t("ratingLevelSetting")}</span>
							<div className="key-levels">
								{[...ratingLevels, "best" as const].map((lv) => (
									<button
										type="button"
										key={lv}
										className={ratingChoice === lv ? "" : "secondary"}
										aria-pressed={ratingChoice === lv}
										onClick={() => setOptions({ ...options, ratingLevel: lv })}
									>
										{lv === "best" ? t("ratingLevelBest") : `Lv${lv}`}
									</button>
								))}
							</div>
							<span className="muted small">{t("ratingLevelHint")}</span>
						</div>
						<label className="check judge-favorite">
							<input
								type="checkbox"
								checked={judgesAsFavorite(options)}
								onChange={(e) => setOptions({ ...options, judgeFavorite: e.target.checked })}
							/>
							<span className="judge-favorite-name">{t("judgeFavorite")}</span>
							<span className="muted small">{t("judgeFavoriteHint")}</span>
						</label>
						<div className="check rating-level rating-helpers" role="group" aria-labelledby="rating-helpers-label">
							<span id="rating-helpers-label">{t("ratingHelpers")}</span>
							<div className="key-levels">
								{Array.from({ length: maxRatingHelpers + 1 }, (_, n) => (
									<button
										type="button"
										key={n}
										className={ratingHelpersOf(options) === n ? "" : "secondary"}
										aria-pressed={ratingHelpersOf(options) === n}
										onClick={() => setOptions({ ...options, ratingHelpers: n })}
									>
										{n}
									</button>
								))}
							</div>
							<span className="muted small">{t("ratingHelpersHint")}</span>
						</div>
						<EventBonusSetting options={options} setOptions={setOptions} />
							<button
								type="button"
								className="secondary help-toggle settings-help-toggle"
								aria-expanded={settingsHelp}
								onClick={() => setSettingsHelp(!settingsHelp)}
							>
								{t("settingsHelp")} {settingsHelp ? "▴" : "▾"}
							</button>
						</div>
					</>
				)}
			</header>
			<main>
				{tab === "cooking" ? (
					<CookingLogView />
				) : tab === "box" ? (
					<BoxView
						box={box}
						adjusted={solverBox}
						setBox={setBox}
						details={boxDetails}
						berriesAsFavorite={judgesAsFavorite(options)}
						ratings={ratings}
						ranks={ranks}
						mintRanks={mintRanks}
						roles={rolesById}
						panelOpen={addOpen}
						setPanelOpen={setAddOpen}
					/>
				) : (
					<div className="solver-view">
						{tab === "energy" && <EnergySettingsCard settings={energy} setSettings={setEnergy} />}
						<DishCard dish={dish} campTicket={options.campTicket} potMultiplier={eventPotMultiplier(options)} />
						{tab === "slots" ? (
							<SolverView
								box={solverBox}
								recipe={dish.recipe}
								yields={yields}
								helpedDetail={helpedDetail}
								details={details}
								tasty={tasty}
								ranks={ranks}
							/>
						) : (
							<EnergyView
								box={solverBox}
								recipe={dish.recipe}
								details={details}
								healedDetail={healedDetail}
								helpedDetail={helpedDetail}
								ranks={ranks}
								settings={energy}
								dishMultiplier={dishMultiplier}
								energyKey={energyKey}
								energyInput={energyInput}
								pinned={pinned}
								excluded={excluded}
								setPinned={setPinned}
								setExcluded={setExcluded}
							/>
						)}
					</div>
				)}
			</main>
			<footer>
				{t("footerData")} <a href="https://github.com/nitoyon/pokesleep-tool">nitoyon/pokesleep-tool</a> (MIT).{" "}
				{t("footerRecipes")} <a href="https://github.com/SleepAPI/SleepAPI">SleepAPI</a> (Apache-2.0).{" "}
				{t("footerIcons")} <a href="https://pokemondb.net/sprites">Pokémon Database</a> (© Nintendo/Game Freak).{" "}
				{t("footerDishArt")} <a href="https://github.com/nerolis-lab/nerolis-lab">SleepAPI</a> (© Nintendo/Creatures/GAME FREAK).{" "}
				{t("footerRecipeNames")} {t("footerAssumptions")} <a href={lang === "en" ? "privacy.html" : `privacy.html#${lang}`}>{t("privacyPolicy")}</a>
			</footer>
		</div>
	);
}
