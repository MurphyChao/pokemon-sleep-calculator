import { useEffect, useMemo, useState } from "react";
import { type BoxEntry, canMint, evolveToFinal, isMinted, maxSubSkillSeeds, scaleLevels } from "../core/box";
import { eventDishMultiplier, eventKey, eventPotMultiplier } from "../core/event";
import { type EnergyTabInput, energyTabKey, energyYields } from "../core/energyTab";
import { useEnergyWarmup } from "./useEnergyWarmup";
import { EventBonusSetting } from "./EventBonus";
import {
	defaultYieldOptions,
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
import { type RatingRole, ratingLevelOf, ratingLevels } from "../core/rating";
import { useRankTables } from "./useRankTables";

type Tab = "box" | "slots" | "energy" | "cooking";

/** A stable empty box, so hooks keyed on the box don't rerun every render. */
const noEntries: BoxEntry[] = [];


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
	// Seeds come last: which subskill slots are unlocked depends on the (scaled) level.
	const solverBox = useMemo(
		() => maxSubSkillSeeds(scaleLevels(evolveToFinal(box, finalEvolution), levelScale), subSkillSeeds),
		[box, finalEvolution, levelScale, subSkillSeeds],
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
			JSON.stringify(energy.favorites),
			energy.fieldBonus,
		],
	);
	const { details, helpedDetail, healedDetail } = boxYields;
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
	 * themselves), whatever the Final evolution option, so they say how good it can become.
	 */
	const ratedBox = useMemo(() => evolveToFinal(mathBox, true), [mathBox]);
	const ratings = useRatings(tab === "box" ? ratedBox : noEntries, options, energy);
	const rankKey = rankSettingsKey(options, energy);
	/**
	 * What each Pokémon is kept for, as its final form (the Box's job filter), and the categories it's ranked in
	 * with these settings (they decide which tables are needed).
	 */
	const jobsById = useMemo(() => {
		const map = new Map<string, { role?: RatingRole; categories: RankCategory[] }>();
		for (const e of ratedBox) {
			try {
				map.set(e.id, rankEntryJob(e, options, energy));
			} catch {
				map.set(e.id, { categories: [] });
			}
		}
		return map;
	}, [ratedBox, rankKey]);
	const rankCategoriesById = useMemo(
		() => new Map([...jobsById].map(([id, job]) => [id, job.categories])),
		[jobsById],
	);
	const rolesById = useMemo(() => new Map([...jobsById].map(([id, job]) => [id, job.role])), [jobsById]);
	const neededRankCategories = useMemo(() => [...rankCategoriesById.values()].flat(), [rankCategoriesById]);
	/** The rank's tables for these settings: shipped for the defaults, otherwise built as the box needs them. */
	const rankTables = useRankTables(options, energy, neededRankCategories);
	/**
	 * Each Pokémon's cross-species rank with these settings; missing while one of its tables is being built,
	 * null if it can't be ranked.
	 */
	const ranks = useMemo(() => {
		const map = new Map<string, Rank | null>();
		if (!rankTables) return map;
		for (const e of ratedBox) {
			if (rankCategoriesById.get(e.id)?.some((c) => rankTables.pending.has(c))) continue;
			try {
				map.set(e.id, rankEntry(e, rankTables.tables, options, energy) ?? null);
			} catch {
				map.set(e.id, null);
			}
		}
		return map;
	}, [ratedBox, rankTables, rankCategoriesById]);
	/**
	 * Mint suggestions: for each Pokémon whose nature has effects and isn't minted, its rank with a Neutralizing
	 * Mint when that's worth it (S, and at least halving its top %; see mintWorthIt).
	 */
	const mintRanks = useMemo(() => {
		const map = new Map<string, Rank>();
		if (!rankTables) return map;
		for (const e of ratedBox) {
			const now = ranks.get(e.id);
			if (!now || !canMint(e.nature) || isMinted(e)) continue;
			try {
				const minted = rankEntry({ ...e, mint: true }, rankTables.tables, options, energy);
				if (minted && mintWorthIt(now, minted)) map.set(e.id, minted);
			} catch {
				// Not rankable minted either.
			}
		}
		return map;
	}, [ratedBox, rankTables, ranks]);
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
		<div className="app" key={lang} lang={lang}>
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
							<label className="check">
								<input
									type="checkbox"
									checked={finalEvolution}
									onChange={(e) => setFinalEvolution(e.target.checked)}
								/>
								{t("finalEvolution")}
								<span className="muted small">{t("finalEvolutionHint")}</span>
							</label>
							<label className="check">
								<input
									type="checkbox"
									checked={subSkillSeeds}
									onChange={(e) => setSubSkillSeeds(e.target.checked)}
								/>
								{t("maxSubSkillSeeds")}
								<span className="muted small">{t("maxSubSkillSeedsHint")}</span>
							</label>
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
								{ratingLevels.map((lv) => (
									<button
										type="button"
										key={lv}
										className={ratingLevelOf(options) === lv ? "" : "secondary"}
										aria-pressed={ratingLevelOf(options) === lv}
										onClick={() => setOptions({ ...options, ratingLevel: lv })}
									>
										Lv{lv}
									</button>
								))}
							</div>
							<span className="muted small">{t("ratingLevelHint")}</span>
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
						details={details}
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
