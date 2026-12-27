import { getMaxSkillLevel } from "../vendor/pokesleep-tool/util/MainSkill";
import Nature, { type NatureEffect } from "../vendor/pokesleep-tool/util/Nature";
import { type IngredientType, IngredientTypes } from "../vendor/pokesleep-tool/util/PokemonIv";
import type { IngredientName } from "../vendor/pokesleep-tool/data/pokemons";
import type { SubSkillType } from "../vendor/pokesleep-tool/util/SubSkill";
import SubSkill from "../vendor/pokesleep-tool/util/SubSkill";
import { type BoxEntry, effectiveNature, maxSubSkillSeeds, picksIngredients, type SubSkillLevel, subSkillLevels, toPokemonIv } from "./box";
// rank.ts imports this module too; these are only called when a Pokémon is valued, not on load.
import { skillAsIngredient, supportSkillAs } from "./rank";
import {
	defaultStrengthOptions,
	defaultYieldOptions,
	soloYieldDetail,
	type StrengthOptions,
	type YieldDetail,
	type YieldOptions,
} from "./yield";

/**
 * What a Pokémon is kept for, which decides what its rating measures:
 * - strength: strength from berries and the main skill (Berries specialists, strength skills like Sceptile's Berry Burst)
 * - ingredients: ingredients from helps and the main skill (Ingredients specialists, Ingredient Draw/Magnet like Sandslash)
 * - hybrid: ingredients and a team support skill, the skill counted as the ingredients it's worth in slots
 *   (Chansey's healing, Drampa's Tasty Chance; see skillAsIngredient in rank.ts)
 * - support: main skill triggers (Skills specialists whose skill gives neither strength nor ingredients)
 */
export type RatingRole = "strength" | "ingredients" | "hybrid" | "support";

type Measure = "strength" | "ingredients" | "skill";
const roleWeights: Record<RatingRole, Partial<Record<Measure, number>>> = {
	strength: { strength: 1 },
	ingredients: { ingredients: 1 },
	hybrid: { ingredients: 1 }, // not used: hybrids are valued per ingredient, the skill as ingredients (below)
	support: { skill: 1 },
};

/**
 * Levels Rarity and Rank can judge Pokémon at (the "Judge at level" setting): its potential at that level, with
 * the subskills and ingredient slots unlocked by then (Lv60: 3 subskills and all 3 ingredients; Lv70: 4
 * subskills; Lv80: all 5), whatever its level now. Lv60 by default: most Pokémon are never raised further,
 * as Lv70 and Lv80 take a great deal of EXP.
 */
export const ratingLevels = [60, 70, 80] as const;
export type RatingLevel = (typeof ratingLevels)[number];
export const defaultRatingLevel: RatingLevel = 60;

/**
 * The level these settings judge Pokémon at. With "best" chosen the app asks for each level in turn (see
 * {@link ratingChoiceOf}); anything else that isn't a level gets the default.
 */
export function ratingLevelOf(options: Pick<YieldOptions, "ratingLevel">): RatingLevel {
	return ratingLevels.find((l) => l === options.ratingLevel) ?? defaultRatingLevel;
}

/** What the "Judge at level" setting is set to: a level, or "best" (the best of the three, judged at each). */
export function ratingChoiceOf(options: Pick<YieldOptions, "ratingLevel">): RatingLevel | "best" {
	return options.ratingLevel === "best" ? "best" : ratingLevelOf(options);
}

/** A Rarity or Rank result at each level, for the "best" choice: which level the shown one is from, and the others. */
export interface LevelResult {
	level: RatingLevel;
	grade: Grade;
	better: number;
}

/**
 * The best of a Pokémon's Rarity or Rank results at each level (fewest rolls better; on a tie the lower level,
 * which takes less raising), with every level's result in `allLevels`. Undefined while any level is still being
 * worked out (so it doesn't change as they come in), null if none could be rated.
 */
export function bestAcrossLevels<T extends { better: number; grade: Grade; level: number }>(
	results: (T | null | undefined)[],
): (T & { allLevels: LevelResult[] }) | null | undefined {
	if (results.some((r) => r === undefined)) return undefined;
	const rated = results.filter((r): r is T => !!r);
	if (rated.length === 0) return null;
	const best = rated.reduce((a, b) => (b.better < a.better || (b.better === a.better && b.level < a.level) ? b : a));
	return {
		...best,
		allLevels: rated.map((r) => ({ level: r.level as RatingLevel, grade: r.grade, better: r.better })),
	};
}

/** How many subskill slots are unlocked at a level (Lv60 → 3). */
export function subSkillSlotsAt(level: number): number {
	return subSkillLevels.filter((lv) => Number(lv.slice(2)) <= level).length;
}

/** The entry's subskills unlocked at a level, in slot order. */
export function subSkillsAt(entry: BoxEntry, level: number): SubSkillType[] {
	return subSkillLevels
		.slice(0, subSkillSlotsAt(level))
		.map((lv) => entry.subSkills[lv])
		.filter((n): n is SubSkillType => !!n);
}

/** Subskills a random roll has: always 5 (so every level draws the same rolls), of which the unlocked ones count. */
const rollSubSkills = subSkillLevels.length;

/**
 * How many of a roll's first subskills are gold, by what the Pokémon is kept for. The game lets a Pokémon's
 * new rolls have gold first subskills once its friendship is high enough (the first past friendship level 10,
 * the first two past 40, the first three at 100), each still drawn from all the gold subskills. Rolls are
 * compared as a player would roll them: strength Pokémon with the first two gold (Berry Finding S, Helping
 * Bonus and Skill Level Up M are gold), skill Pokémon with the first one, and Pokémon kept for ingredients
 * with none (no gold subskill adds ingredients, so a gold slot would only take the place of Ingredient Finder).
 */
export const goldSlotsByRole: Record<RatingRole, number> = { strength: 2, support: 1, ingredients: 0, hybrid: 0 };

const goldSubSkills = SubSkill.allSubSkills.filter((s) => s.isGold);

/**
 * A random roll's 5 different subskills, in slot order: the first `goldSlots` drawn from the gold subskills, the
 * rest from all the others left, each equally likely. Rarity and Rank draw rolls with this (in the same order of
 * `random()` calls), so the best species' Rank equals its Rarity.
 */
export function drawSubSkills(random: () => number, goldSlots: number): SubSkillType[] {
	const pool = [...SubSkill.allSubSkills];
	const roll: SubSkillType[] = [];
	while (roll.length < rollSubSkills) {
		const from = roll.length < goldSlots ? pool.filter((s) => goldSubSkills.includes(s)) : pool;
		const pick = from[Math.floor(random() * from.length)];
		pool.splice(pool.indexOf(pick), 1);
		roll.push(pick.name);
	}
	return roll;
}

/** Most teammates the "Helping Bonus teammates" setting can assume. */
export const maxRatingHelpers = 4;

/**
 * How many teammates with Helping Bonus Rarity and Rank assume (the "Helping Bonus teammates" setting): 0–4,
 * whole numbers; anything else gets 0. Each Pokémon is judged helping 5% faster per teammate, its own speed
 * subskills and Helping Bonus included, up to the game's 35% cap on subskill helping speed (the yield model's
 * helpBonusCount), so with 2 or more teammates stacked speed subskills are worth less than alone.
 */
export function ratingHelpersOf(options: Pick<YieldOptions, "ratingHelpers">): number {
	const n = options.ratingHelpers;
	return typeof n === "number" && Number.isInteger(n) && n > 0 ? Math.min(maxRatingHelpers, n) : 0;
}

/** The game's cap on helping speed from subskills: Helping Speed S/M and every Helping Bonus on the team. */
const subSkillSpeedCap = 0.35;

/**
 * What Helping Bonus adds for the rest of the team, in units of the Pokémon's own baseline value (neutral
 * nature, no subskills, with `helpers` teammates' Helping Bonus; that baseline is 1): the yield model only
 * counts its own 5% faster helping, but the 4 teammates also help 5% faster. Assumes teammates produce as much
 * as this Pokémon's baseline and have no speed subskills, so they already help 5% × `helpers` faster: with
 * none, 1/0.95 − 1 ≈ 5.3% more helps each, about +21% in all; a little more with more helpers (each 5% is a
 * bigger share of the time left), as long as the 35% cap isn't reached.
 */
export function helpingBonusTeamValueAt(helpers: number): number {
	const speed = (n: number) => Math.min(subSkillSpeedCap, 0.05 * n);
	return 4 * ((1 - speed(helpers)) / (1 - speed(helpers + 1)) - 1);
}

/** {@link helpingBonusTeamValueAt} with no other Helping Bonus on the team: about +21%. */
export const helpingBonusTeamValue = helpingBonusTeamValueAt(0);

/**
 * Random rolls (nature and 5 subskills) sampled per species to place a Pokémon among all its possible
 * rolls. Odds of a better roll are resolved down to about 1 in this many.
 */
export const rollSampleSize = 2000;
/** Seed of the random rolls (the same every time, so ratings don't change between visits; Rank uses it too). */
export const rollSeed = 20261118;

export const grades = ["S", "A", "B", "C", "D"] as const;
export type Grade = (typeof grades)[number];

/** For each grade but the last: the share of random rolls that may be better (S: top 3%, A: top 15%…). */
const gradeThresholds: [Grade, number][] = [
	["S", 0.03],
	["A", 0.15],
	["B", 0.5],
	["C", 0.8],
];

/** The grade for a Pokémon that `better` (0–1) of random rolls beat. */
export function gradeOf(better: number): Grade {
	return gradeThresholds.find(([, max]) => better < max)?.[0] ?? "D";
}

export interface Rating {
	role: RatingRole;
	/**
	 * 0–1: the share of random rolls of the same Pokémon (any nature and 5 different subskills, all equally
	 * likely) that are better for its role, i.e. the chance that a new one would beat it. 0.03 = top 3%.
	 */
	better: number;
	grade: Grade;
	/** 0–100: the Pokémon's value as a share of the best nature and subskills it could have. */
	ofBest: number;
	/**
	 * For Ingredients specialists: the ingredient their best rank is for. They're ranked for each
	 * ingredient they can gather, against rolls with any ingredient combination that can gather it.
	 */
	ingredient?: IngredientName;
	/**
	 * The best nature and subskills found (as rolled, before Sub Skill Seeds), which score 100; for
	 * Ingredients specialists also the best ingredient combination for `ingredient`.
	 */
	best: { nature: string; subSkills: SubSkillType[]; combo?: IngredientType };
	/** Main skill level the Pokémon was rated at. */
	skillLevel: number;
	/** Whether the main skill is rated at its max level ({@link maxesSkill}). */
	skillMaxed: boolean;
	/** The level it's judged at ({@link ratingLevelOf}). */
	level: RatingLevel;
	/** With "best" chosen (set by the app): the result at every level, this one's among them. */
	allLevels?: LevelResult[];
	/** Judged with every berry a favorite ({@link judgedStrength}). */
	berriesAsFavorite?: boolean;
	/** Teammates with Helping Bonus it's judged with ({@link ratingHelpersOf}), if any. */
	helpers?: number;
}

/**
 * The strength settings Rarity and Rank judge with: the user's, but with every Pokémon's berry a favorite (×2).
 * Favorites change with the week's island, while Rarity and Rank help decide what to keep and raise for good,
 * and a berry Pokémon is fielded when its berry is a favorite: so it's judged on those weeks, whatever this
 * week's are. Within a strength category (one type) everyone gets the same; the solvers keep the user's own.
 * With the "judge as a favorite" setting off ({@link YieldOptions.judgeFavorite}), the favorites set.
 */
export function judgedStrength(strength: StrengthOptions, options: Pick<YieldOptions, "judgeFavorite">): StrengthOptions {
	if (!judgesAsFavorite(options) || strength.favorites === "all") return strength;
	// Every berry a favorite names no island, so no Expert Mode either.
	const { expert: _, ...rest } = strength;
	return { ...rest, favorites: "all" };
}

/** Whether Rarity and Rank count every berry as a favorite with these options (on unless turned off). */
export const judgesAsFavorite = (options: Pick<YieldOptions, "judgeFavorite">) => options.judgeFavorite !== false;

/**
 * Whether a Pokémon is benchmarked with the main skill at its max level: all but Ingredients specialists
 * rated on ingredients alone (e.g. Blastoise with Ingredient Magnet S), which keep their own skill level,
 * since players tend to save Main Skill Seeds for other Pokémon. Skills specialists with an ingredient
 * skill (Sandslash, Crustle) and Ingredients specialists with a support skill (Chansey) are maxed.
 */
export function maxesSkill(role: RatingRole, specialty: string): boolean {
	return !(role === "ingredients" && specialty === "Ingredients");
}

/**
 * Subskills in slot order, unlocked as at `level`, after using Sub Skill Seeds as far as they go, by the same
 * rules as the solvers' option: S → M → L, never giving a Pokémon the same subskill twice. Only the unlocked
 * ones are returned (the others do nothing).
 */
export function seedSubSkills(subSkills: SubSkillType[], level: number): SubSkillType[] {
	const unlocked = subSkills.slice(0, subSkillSlotsAt(level));
	const slots: Partial<Record<SubSkillLevel, SubSkillType>> = {};
	unlocked.forEach((s, i) => {
		slots[subSkillLevels[i]] = s;
	});
	const [seeded] = maxSubSkillSeeds([{ id: "", pokemonName: "", level, ingredient: "AAA", nature: "Serious", subSkills: slots }], true);
	return subSkillLevels.map((lv) => seeded.subSkills[lv]).filter((n): n is SubSkillType => !!n);
}

/**
 * Subskills that can raise the role's measures in the yield model. Berry Finding S only helps strength,
 * Ingredient Finder only ingredients (it lowers berries), and skill subskills only matter when the main
 * skill counts towards the role.
 */
function candidateSubSkills(role: RatingRole, skillCounts: boolean, options: YieldOptions): SubSkillType[] {
	const names: SubSkillType[] = ["Helping Speed M", "Helping Speed S", "Helping Bonus"];
	if (role === "strength") names.push("Berry Finding S");
	if (role === "ingredients" || role === "hybrid") names.push("Ingredient Finder M", "Ingredient Finder S");
	if (skillCounts) names.push("Skill Trigger M", "Skill Trigger S", "Skill Level Up M", "Skill Level Up S");
	if (options.inventoryLimit) names.push("Inventory Up L", "Inventory Up M", "Inventory Up S");
	if (options.energy === "simulated") names.push("Energy Recovery Bonus");
	return names;
}

/**
 * What a nature does in the yield model: EXP gains never matter here, and energy recovery only with
 * simulated energy. Natures with the same class give the same yields.
 */
export function natureClass(n: Nature, options: YieldOptions): string {
	const relevant = (effect: NatureEffect) =>
		effect !== "EXP gains" && effect !== "No effect" && (effect !== "Energy recovery" || options.energy === "simulated");
	return `${relevant(n.upEffect) ? n.upEffect : "-"}/${relevant(n.downEffect) ? n.downEffect : "-"}`;
}

/** One nature per class; the class with no effect is represented by Serious. */
function candidateNatures(options: YieldOptions): string[] {
	const seen = new Map<string, string>();
	for (const n of Nature.allNatures) {
		const key = natureClass(n, options);
		if (!seen.has(key)) seen.set(key, key === "-/-" ? "Serious" : n.name);
	}
	return [...seen.values()];
}

/**
 * What a set of subskills does in the yield model: helping speed, ingredient finder, skill trigger, Skill
 * Level Up and inventory add up (Inventory Up S + M = L), the rest are on or off. Sets with the same key
 * give the same yields.
 */
export function subSkillsKey(subSkills: SubSkill[]): string {
	let speed = 0;
	let ing = 0;
	let trigger = 0;
	let levelUp = 0;
	let inventory = 0;
	for (const s of subSkills) {
		speed += s.helpingSpeed;
		ing += s.ingredientFinder;
		trigger += s.skillTrigger;
		levelUp += s.skillLevelUp;
		inventory += s.inventory;
	}
	const has = (name: SubSkillType) => (subSkills.some((s) => s.name === name) ? 1 : 0);
	return [speed, ing, trigger, levelUp, inventory, has("Berry Finding S"), has("Helping Bonus"), has("Energy Recovery Bonus")].join(",");
}

/** A small deterministic random number generator (mulberry32), so samples are the same on every load. */
export function seededRandom(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Values of {@link rollSampleSize} random rolls for each of the problem's goals, sorted: a nature and 5
 * different subskills, each equally likely (the game doesn't publish the real odds) but for the gold first
 * subskills of the Pokémon's role ({@link goldSlotsByRole}, {@link drawSubSkills}), all unlocked as at the
 * rating level and upgraded with Sub Skill Seeds like the Pokémon being rated, and an ingredient
 * combination from the goal's {@link RatingGoal.combos}, each equally likely. Rolls that do the same in
 * the yield model share one calculation.
 */
export function sampleRolls(problem: RatingProblem, options: YieldOptions, count = rollSampleSize): Float64Array[] {
	const natures = Nature.allNatures;
	const goldSlots = goldSlotsByRole[problem.role];
	const memo = new Map<string, YieldDetail>();
	return problem.goals.map((goal) => {
		const random = seededRandom(rollSeed);
		const values = new Float64Array(count);
		for (let i = 0; i < count; i++) {
			const combo = goal.combos[Math.floor(random() * goal.combos.length)];
			const nature = natures[Math.floor(random() * natures.length)];
			const names = drawSubSkills(random, goldSlots);
			const key = `${combo}|${natureClass(nature, options)}|${subSkillsKey(seedSubSkills(names, problem.level).map((n) => new SubSkill(n)))}`;
			let detail = memo.get(key);
			if (detail === undefined) {
				detail = problem.detailOf(nature.name, names, combo);
				memo.set(key, detail);
			}
			values[i] = goal.value(detail, names);
		}
		return values.sort();
	});
}

/** The share of sorted `values` that are better than `value` (ignoring rounding differences). */
export function shareBetter(values: Float64Array, value: number): number {
	const threshold = value + Math.abs(value) * 1e-9;
	let lo = 0;
	let hi = values.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (values[mid] <= threshold) lo = mid + 1;
		else hi = mid;
	}
	return values.length > 0 ? (values.length - lo) / values.length : 0;
}

function skillLevelUp(names: (SubSkillType | null | undefined)[]): number {
	return names.reduce((sum, n) => sum + (n ? new SubSkill(n).skillLevelUp : 0), 0);
}

/**
 * The entry's main skill level without its subskills' Skill Level Up: the level entered (as shown in the
 * game) already includes the subskills unlocked at the entry's real level, before the solvers' level
 * scaling and Sub Skill Seeds. Older entries without one get pokesleep-tool's default for the species,
 * which doesn't.
 */
function baseSkillLevel(entry: BoxEntry): number {
	const iv = toPokemonIv({
		...entry,
		level: entry.scaledFrom ?? entry.level,
		subSkills: { ...entry.subSkills, ...entry.seededFrom },
	});
	if (entry.skillLevel === undefined) return iv.skillLevel;
	return Math.max(1, iv.skillLevel - skillLevelUp(iv.activeSubSkills.map((s) => s.name)));
}

/** The Pokémon at the rating level with the given nature and subskills (all unlocked). */
function build(entry: BoxEntry, skillLevel: number, nature: string, subSkills: SubSkillType[], level: number): BoxEntry {
	const slots: Partial<Record<SubSkillLevel, SubSkillType | null>> = {};
	subSkillLevels.forEach((lv, i) => {
		slots[lv] = subSkills[i] ?? null;
	});
	return { ...entry, level, nature, subSkills: slots, skillLevel };
}

function measures(d: YieldDetail): Record<Measure, number> {
	return {
		strength: d.berryStrength + d.skillStrength,
		ingredients: Object.values(d.total).reduce((a, b) => a + (b ?? 0), 0),
		skill: d.skillsPerDay,
	};
}

/** The role a Pokémon is rated for, from its specialty and what its main skill does. */
export function ratingRole(specialty: string, detail: YieldDetail): RatingRole {
	const givesIngredients = Object.keys(detail.skill).length > 0;
	if (specialty === "Berries") return "strength";
	if (specialty === "Ingredients") {
		const supportsTeam = detail.tasty !== undefined || (detail.heal?.team ?? 0) > 0;
		return supportsTeam && !givesIngredients ? "hybrid" : "ingredients";
	}
	// A skill giving ingredients is an ingredient skill, unless it also raises the Extra Tasty chance (Heracross's
	// Bulk Up: random ingredients plus half a Tasty Chance), whose random ingredients only add to that.
	if (givesIngredients && !detail.tasty) return "ingredients";
	return detail.skillStrength > 0 ? "strength" : "support";
}

/**
 * Something a Pokémon is ranked on. Most Pokémon have one goal, their role's value; Ingredients specialists
 * have one per ingredient they can gather (see {@link ratingProblem}), and their best rank counts.
 */
export interface RatingGoal {
	/** For Ingredients specialists: the one ingredient this goal counts. */
	ingredient?: IngredientName;
	/** The value of a build with this yield detail and these subskills as rolled. */
	value: (detail: YieldDetail, subSkills: SubSkillType[]) => number;
	/** Ingredient combination of the best build searched for (the Pokémon's own, or the best for `ingredient`). */
	combo: IngredientType;
	/**
	 * Ingredient combinations of the random rolls it's ranked against: the Pokémon's own, or for an
	 * ingredient every combination that can gather it.
	 */
	combos: IngredientType[];
}

/** What the rating of one Pokémon works with. */
export interface RatingProblem {
	role: RatingRole;
	/**
	 * Yield detail of the Pokémon at the rating level with this nature and these subskills as rolled
	 * (Sub Skill Seeds are applied, see {@link seedSubSkills}), and this ingredient combination.
	 */
	detailOf: (nature: string, subSkills: SubSkillType[], combo?: IngredientType) => YieldDetail;
	goals: RatingGoal[];
	/** Main skill level for these subskills as rolled. */
	skillLevelOf: (subSkills: SubSkillType[]) => number;
	/** Whether the main skill is at its max level ({@link maxesSkill}). */
	skillMaxed: boolean;
	natures: string[];
	candidates: SubSkillType[];
	/** Identifies the best builds and rolls: species, base skill level, settings (and ingredients if fixed). */
	key: string;
	/** The Pokémon's main skill, and the settings it's measured with. */
	skill: string;
	/**
	 * Whether the skill gives something other than strength besides any strength (Latias's Heal Pulse: energy
	 * and extra helps). For most skills the value per day is the strength, or there's no strength.
	 */
	skillHasSupportPart: boolean;
	options: YieldOptions;
	strength: StrengthOptions;
	/** The level the Pokémon is judged at ({@link ratingLevelOf}). */
	level: RatingLevel;
	/** Subskill slots unlocked at that level: subskills past these are ignored. */
	slots: number;
	/** Teammates with Helping Bonus it's judged with ({@link ratingHelpersOf}). */
	helpers: number;
	/** What its own Helping Bonus adds for the team, with those helpers ({@link helpingBonusTeamValueAt}). */
	helpingBonusValue: number;
}

/** A goal's value as a function of nature and subskills, at its own combination (or `combo`). */
export function goalValue(problem: RatingProblem, goal: RatingGoal, combo = goal.combo) {
	return (nature: string, subSkills: SubSkillType[]) => goal.value(problem.detailOf(nature, subSkills, combo), subSkills);
}

/** Ingredient combinations a species can have: B needs a second ingredient, C a third. */
function speciesCombos(ing2: unknown, ing3: unknown): IngredientType[] {
	return IngredientTypes.filter((c) => (ing2 || !c.includes("B")) && (ing3 || !c.includes("C")));
}

export function ratingProblem(
	entry: BoxEntry,
	options: YieldOptions = defaultYieldOptions,
	settingsStrength: StrengthOptions = defaultStrengthOptions,
): RatingProblem {
	const strength = judgedStrength(settingsStrength, options);
	const iv = toPokemonIv(entry);
	const pokemon = iv.pokemon;
	const maxSkill = getMaxSkillLevel(pokemon.skill);
	const base = baseSkillLevel(entry);
	const level = ratingLevelOf(options);
	const slots = subSkillSlotsAt(level);
	const helpers = ratingHelpersOf(options);
	const helpingBonusValue = helpingBonusTeamValueAt(helpers);
	const detailAt = (skillLevel: number, nature: string, seeded: SubSkillType[], combo: IngredientType) =>
		soloYieldDetail(build({ ...entry, ingredient: combo }, skillLevel, nature, seeded, level), options, strength, helpers);
	// What the main skill does doesn't depend on its level, so the role can be found at any level.
	const role = ratingRole(pokemon.specialty, detailAt(base, "Serious", [], entry.ingredient));
	const skillMaxed = maxesSkill(role, pokemon.specialty);
	const seededSkillLevel = (seeded: SubSkillType[]) =>
		skillMaxed ? maxSkill : Math.min(maxSkill, base + skillLevelUp(seeded));
	const detailOf = (nature: string, subSkills: SubSkillType[], combo: IngredientType = entry.ingredient) => {
		const seeded = seedSubSkills(subSkills, level);
		return detailAt(seededSkillLevel(seeded), nature, seeded, combo);
	};
	// Only an unlocked Helping Bonus counts.
	const bonus = (subSkills: SubSkillType[]) =>
		subSkills.slice(0, slots).includes("Helping Bonus") ? helpingBonusValue : 0;
	const baseline = detailOf("Serious", []);
	const skillCounts =
		role === "hybrid" ||
		role === "support" ||
		(role === "strength" ? baseline.skillStrength > 0 : Object.keys(baseline.skill).length > 0);
	const common = {
		role,
		detailOf,
		skillLevelOf: (subSkills: SubSkillType[]) => seededSkillLevel(seedSubSkills(subSkills, level)),
		skillMaxed,
		natures: candidateNatures(options),
		candidates: candidateSubSkills(role, skillCounts, options),
		skill: pokemon.skill,
		skillHasSupportPart:
			baseline.skillStrength > 0 && baseline.skillValue > 0 && Math.abs(baseline.skillValue - baseline.skillStrength) > 1,
		options,
		strength,
		level,
		slots,
		helpers,
		helpingBonusValue,
	};
	const settingsKey = [base, JSON.stringify(options), JSON.stringify(strength)].join("|");

	if (role === "ingredients" || role === "hybrid") {
		// One goal per ingredient (also for ingredient-skill users like Sandslash, as the rank measures them):
		// how much of it the Pokémon gathers, against rolls with any ingredient combination that can gather it.
		// A hybrid's skill counts too, as the amount of the ingredient it's worth in slots: the share of a slot
		// of the best Pokémon with that skill, times what a slot of the best gatherer of the ingredient brings
		// ({@link skillAsIngredient}), as the rank measures it.
		// Each ingredient is measured against the most of it a neutral Pokémon of this species can gather.
		const combos = speciesCombos(pokemon.ing2, pokemon.ing3);
		const baselines = combos.map((combo) => ({ combo, detail: detailOf("Serious", [], combo) }));
		const names = [...new Set([pokemon.ing1?.name, pokemon.ing2?.name, pokemon.ing3?.name])].filter(
			(n): n is IngredientName => !!n,
		);
		const slotOf = { A: pokemon.ing1?.name, B: pokemon.ing2?.name, C: pokemon.ing3?.name } as Record<string, string | undefined>;
		const goals = names.map((ingredient): RatingGoal => {
			const top = baselines.reduce((a, b) => ((b.detail.total[ingredient] ?? 0) > (a.detail.total[ingredient] ?? 0) ? b : a));
			const norm = top.detail.total[ingredient] ?? 0;
			const credit = (d: YieldDetail) =>
				role === "hybrid" ? skillAsIngredient(pokemon.skill, ingredient, d, options, strength) : 0;
			const worth = (d: YieldDetail) => (d.total[ingredient] ?? 0) + credit(d);
			return {
				ingredient,
				combo: top.combo,
				combos: combos.filter((c) => [...c].some((slot) => slotOf[slot] === ingredient)),
				// Helping Bonus: the team value of a neutral Pokémon's worth (skill included), as in the rank.
				value: (d, subSkills) => (norm > 0 ? (worth(d) + bonus(subSkills) * worth(top.detail)) / norm : 0),
			};
		});
		return { ...common, goals, key: [entry.pokemonName, "any", settingsKey].join("|") };
	}

	const weights = Object.entries(roleWeights[role]) as [Measure, number][];
	// Measured against a fixed neutral Pokémon (AAA) and against rolls with any ingredient combination (part of
	// a roll's luck too), so this is exactly the rank's measure for the best species of its category.
	const neutral = detailOf("Serious", [], "AAA");
	const baseMeasures = measures(neutral);
	// A strength Pokémon whose skill also does a support skill's job (Latias's Heal Pulse restores energy) gets
	// that part as the strength it's worth in slots, as in the rank; 0 for everyone else.
	const credit = (d: YieldDetail) =>
		role === "strength" && common.skillHasSupportPart
			? supportSkillAs(pokemon.skill, `strength:${pokemon.type}`, d, options, strength)
			: 0;
	// Worked out on first use, not here: the references it needs are found from every species' rating problem.
	let baseCredit: number | undefined;
	const goal: RatingGoal = {
		combo: entry.ingredient,
		combos: speciesCombos(pokemon.ing2, pokemon.ing3),
		value: (d, subSkills) => {
			const m = measures(d);
			const own = weights.reduce((sum, [k, w]) => sum + (baseMeasures[k] > 0 ? (w * m[k]) / baseMeasures[k] : 0), 0);
			const extra = baseMeasures.strength > 0 ? credit(d) / baseMeasures.strength : 0;
			// Helping Bonus: the team value of a neutral Pokémon's worth (support part included), as in the rank.
			baseCredit ??= baseMeasures.strength > 0 ? credit(neutral) / baseMeasures.strength : 0;
			return own + extra + bonus(subSkills) * (1 + baseCredit);
		},
	};
	return {
		...common,
		goals: [goal],
		key: [entry.pokemonName, entry.ingredient, settingsKey].join("|"),
	};
}

type BestBuild = { value: number; nature: string; subSkills: SubSkillType[] };

/** Best builds and sampled rolls of each goal, by {@link RatingProblem.key}. */
const speciesCache = new Map<string, { best: BestBuild[]; rolls: Float64Array[] }>();

/**
 * Rates a Pokémon's nature and subskills for its role, at its potential at the level judged at (the subskills
 * and ingredients unlocked by then, see {@link ratingLevelOf}), with the yield model and settings the solvers use: where it ranks among random
 * rolls of the same Pokémon ({@link sampleRolls}), and how close it comes to the best nature and subskills
 * ({@link searchBest}). Each measure is taken relative to the same Pokémon with a neutral nature and no
 * subskills, so a hybrid's ingredients and skill triggers can be added up. Every build is benchmarked with
 * Sub Skill Seeds used as far as they go, and with the main skill at its max level except for pure
 * ingredient specialists, which keep their own skill level plus Skill Level Up ({@link maxesSkill}).
 *
 * Pokémon kept for ingredients (Ingredients specialists, ingredient-skill users like Sandslash) are ranked for
 * each ingredient they can gather, against rolls with any ingredient combination that can gather it, and their
 * best rank counts: an AAA Charizard ranks high for Bean Sausage.
 */
export function rateEntry(
	entry: BoxEntry,
	options: YieldOptions = defaultYieldOptions,
	strength: StrengthOptions = defaultStrengthOptions,
): Rating {
	// Mythical Pokémon (Mew, Darkrai) choose their ingredients (and Mew its skill) rather than rolling A/B/C
	// combinations, which Rarity compares against: they aren't rated (shown as "–").
	if (picksIngredients(entry.pokemonName)) throw new Error(`Mythical Pokémon aren't rated: ${entry.pokemonName}`);
	const problem = ratingProblem(entry, options, strength);
	let species = speciesCache.get(problem.key);
	if (!species) {
		species = {
			best: problem.goals.map((g) => searchBest(goalValue(problem, g), problem.natures, problem.candidates, problem.slots)),
			rolls: sampleRolls(problem, options),
		};
		speciesCache.set(problem.key, species);
	}
	const own = subSkillsAt(entry, problem.level);
	const detail = problem.detailOf(effectiveNature(entry), own);
	const ranked = problem.goals.map((goal, i) => {
		const current = goal.value(detail, own);
		const best = (species as { best: BestBuild[] }).best[i];
		return {
			goal,
			best,
			better: shareBetter((species as { rolls: Float64Array[] }).rolls[i], current),
			ofBest: best.value > 0 ? Math.min(100, (current / best.value) * 100) : 0,
		};
	});
	const top = ranked.reduce((a, b) => (b.better < a.better || (b.better === a.better && b.ofBest > a.ofBest) ? b : a));
	return {
		role: problem.role,
		...(top.goal.ingredient && { ingredient: top.goal.ingredient }),
		better: top.better,
		grade: gradeOf(top.better),
		ofBest: top.ofBest,
		best: {
			nature: top.best.nature,
			subSkills: top.best.subSkills,
			...(top.goal.ingredient && { combo: top.goal.combo }),
		},
		skillLevel: problem.skillLevelOf(own),
		skillMaxed: problem.skillMaxed,
		level: problem.level,
		...(judgesAsFavorite(options) && { berriesAsFavorite: true }),
		...(problem.helpers > 0 && { helpers: problem.helpers }),
	};
}

/**
 * Local search, with the nature as one more thing to change: starting from a neutral nature and no
 * subskills, repeatedly make the single change (add a subskill, replace one, or change the nature) that
 * helps most; when none does, also try changing the nature together with one subskill, then replacing two
 * subskills at once. Exhaustive search is too slow to run for a whole box; on every Pokémon this finds the
 * same best value (checked once against an exhaustive search, and for a few Pokémon in rating.test.ts).
 */
export function searchBest(
	valueOf: (nature: string, subSkills: SubSkillType[]) => number,
	natures: string[],
	candidates: SubSkillType[],
	/** Subskill slots unlocked at the level judged at (builds have at most this many). */
	slots: number = subSkillLevels.length,
): { value: number; nature: string; subSkills: SubSkillType[] } {
	let current = { value: valueOf("Serious", []), nature: "Serious", subSkills: [] as SubSkillType[] };
	for (;;) {
		let next = current;
		const consider = (nature: string, subSkills: SubSkillType[]) => {
			const value = valueOf(nature, subSkills);
			if (value > next.value + 1e-9) next = { value, nature, subSkills };
		};
		for (const n of natures) if (n !== current.nature) consider(n, current.subSkills);
		for (const s of candidates) {
			if (current.subSkills.includes(s)) continue;
			if (current.subSkills.length < slots) consider(current.nature, [...current.subSkills, s]);
			for (let i = 0; i < current.subSkills.length; i++) {
				consider(current.nature, current.subSkills.map((x, j) => (j === i ? s : x)));
			}
		}
		if (next === current) {
			// Stuck: also try changing the nature together with one subskill (adding or replacing one).
			for (const n of natures) {
				if (n === current.nature) continue;
				for (const s of candidates) {
					if (current.subSkills.includes(s)) continue;
					if (current.subSkills.length < slots) consider(n, [...current.subSkills, s]);
					for (let i = 0; i < current.subSkills.length; i++) {
						consider(n, current.subSkills.map((x, j) => (j === i ? s : x)));
					}
				}
			}
		}
		if (next === current) {
			// Still stuck: try replacing two subskills at once.
			const free = candidates.filter((s) => !current.subSkills.includes(s));
			for (let i = 0; i < current.subSkills.length; i++) {
				for (let j = i + 1; j < current.subSkills.length; j++) {
					for (let a = 0; a < free.length; a++) {
						for (let b = a + 1; b < free.length; b++) {
							consider(current.nature, current.subSkills.map((x, k) => (k === i ? free[a] : k === j ? free[b] : x)));
						}
					}
				}
			}
		}
		if (next === current) return current;
		current = next;
	}
}
