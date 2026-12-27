import { type IngredientName, IngredientNames } from "../vendor/pokesleep-tool/data/pokemons";
import { type EventOptions, eventParameter } from "./event";
import { getIngredientDrawIngredients, getMaxSkillLevel, getSkillSubValue } from "../vendor/pokesleep-tool/util/MainSkill";
import type PokemonIv from "../vendor/pokesleep-tool/util/PokemonIv";
import PokemonStrength, { type StrengthResult } from "../vendor/pokesleep-tool/util/PokemonStrength";
import { AlwaysTap } from "../vendor/pokesleep-tool/util/Energy";
import {
	allFavoriteFieldIndex,
	createStrengthParameter,
	type ExpertEffects,
	noFavoriteFieldIndex,
} from "../vendor/pokesleep-tool/util/StrengthParameter";
import type { PokemonType } from "../vendor/pokesleep-tool/data/pokemons";
import { type BoxEntry, toPokemonIv } from "./box";
import type { TastySource } from "./tasty";

export type IngredientYield = Partial<Record<IngredientName, number>>;

export interface YieldOptions extends EventOptions {
	/**
	 * true: the bag can fill up (collected every 3 hours while awake, not while asleep).
	 * false: ingredients are collected continuously, so the bag never fills.
	 */
	inventoryLimit: boolean;
	/** Good Camp Ticket: help speed ×1.2 and inventory ×1.2. */
	campTicket: boolean;
	/**
	 * "full": energy stays at 100 all day (fastest helping).
	 * "simulated": energy drains while awake and is restored by sleep (100 sleep score) and by healers.
	 */
	energy: "full" | "simulated";
	/**
	 * Sleep score 0–100: 100 = 8.5 hours of sleep. Asleep, the bag isn't emptied and energy recovers
	 * (more with a higher score). 0 = no sleep: every hour counts as awake, with no overnight recovery.
	 */
	sleepScore: number;
	/**
	 * Rarity and Rank only (not yields or the solvers): the level Pokémon are judged at, see ratingLevelOf in
	 * rating.ts, or "best": the app judges at each level and shows the best (the core only ever gets a level).
	 * Missing in settings saved before it existed: the default (60).
	 */
	ratingLevel?: 60 | 70 | 80 | "best";
	/**
	 * Rarity and Rank only: judge every Pokémon's berry as a favorite whatever this week's favorites are (see
	 * judgedStrength in rating.ts); false: with the favorites set. Missing (settings saved before it): true.
	 */
	judgeFavorite?: boolean;
	/**
	 * Rarity and Rank only: how many teammates (0–4) are assumed to have Helping Bonus, so each Pokémon helps
	 * 5% faster per teammate, with its own speed subskills, its own Helping Bonus and theirs capped at 35% in
	 * all (see ratingHelpersOf in rating.ts). Missing (settings saved before it): 0.
	 */
	ratingHelpers?: number;
}

export const defaultYieldOptions: YieldOptions = {
	inventoryLimit: true,
	campTicket: false,
	energy: "full",
	sleepScore: 0,
	eventBonus: "default",
	ratingLevel: 60,
	judgeFavorite: true,
};

/** A main skill that restores energy, per trigger. */
export interface HealSource {
	/** Expected energy every team member (including this one) gets per trigger. */
	team: number;
	/** Extra energy only this Pokémon gets per trigger. */
	self: number;
	triggersPerDay: number;
}

/** Energy restored during the day, in pokesleep-tool's terms: `count` evenly spaced restores of `energy` each. */
export interface Heal {
	count: number;
	energy: number;
}

/**
 * Healing a Pokémon receives from the team's healers (`team`, which may include itself) plus its own
 * self-healing skill. Spread over a whole number of evenly spaced restores, as pokesleep-tool models it.
 */
export function healFor(team: HealSource[], own?: HealSource): Heal | undefined {
	let triggers = 0;
	let energy = 0;
	for (const h of team) {
		if (h.team <= 0) continue;
		triggers += h.triggersPerDay;
		energy += h.triggersPerDay * h.team;
	}
	if (own && own.self > 0) {
		triggers += own.triggersPerDay;
		energy += own.triggersPerDay * own.self;
	}
	if (energy <= 0) return undefined;
	const count = Math.max(1, Math.round(triggers));
	return { count, energy: energy / count };
}

/** Settings that change strength (energy) but not ingredient yields. */
export interface StrengthOptions {
	/**
	 * Favorite berries (worth ×2): none, all, or three berry types (in Expert Mode the main berry first, then the
	 * two sub berries).
	 */
	favorites: "none" | "all" | PokemonType[];
	/** Island bonus in percent; multiplies berries, dishes and strength skills. */
	fieldBonus: number;
	/**
	 * An Expert Mode island (with three favorites): Greengrass Isle (Expert, field 7) or Cyan Beach (Expert, field 8),
	 * and the week's expert effect for the favorite berries' Pokémon: berries ×2.4 instead of ×2 ("berry"), an extra
	 * ingredient per help ("ing") or skill triggers ×1.25 ("skill"). The main berry's Pokémon help faster and have
	 * a skill level more; the other berries' help slower (pokesleep-tool's model).
	 */
	expert?: { field: ExpertField; effect: ExpertEffects };
}

/** pokesleep-tool's field indices of the Expert Mode islands. */
export type ExpertField = 7 | 8;

/**
 * The strength settings that pick the favorites, for cache keys: the favorites, with the Expert Mode island when one
 * is set (so keys made before Expert Mode existed, the shipped rank tables' among them, stay the same).
 */
export function favoritesKeyOf(strength: StrengthOptions): unknown {
	return strength.expert && Array.isArray(strength.favorites) ? [strength.favorites, strength.expert] : strength.favorites;
}

export const defaultStrengthOptions: StrengthOptions = { favorites: "none", fieldBonus: 0 };

export interface YieldDetail {
	/** Ingredients from regular helps. */
	help: IngredientYield;
	/** Expected ingredients from the main skill. */
	skill: IngredientYield;
	/** help + skill */
	total: IngredientYield;
	/** Set if the main skill raises the Extra Tasty chance. */
	tasty?: TastySource;
	/** Set if the main skill restores energy. */
	heal?: HealSource;
	/** Strength per day from berries. */
	berryStrength: number;
	/** Strength per day from the main skill, excluding skills that give ingredients (those go into the dish). */
	skillStrength: number;
	/** Main skill triggers per day. */
	skillsPerDay: number;
	/**
	 * What the main skill gives per day in its own unit (energy restored, Extra Tasty chance, dream shards,
	 * strength…), as pokesleep-tool computes it.
	 */
	skillValue: number;
	/** Set if the Pokémon has an unlocked Helping Bonus subskill (teammates help 5% faster). */
	helpingBonus?: boolean;
	/** What one extra help (from a teammate's Extra Helpful S or Skillful Help S) brings this Pokémon. */
	perHelp?: HelpOutput;
	/** Chance (0–1) that one of its helps triggers its main skill. */
	skillRate?: number;
	/** Set if the main skill gives extra helps to a random team member (Extra Helpful S, Skillful Help S). */
	extraHelps?: ExtraHelpSource;
}

/** The output of one help: berry strength and ingredients. */
export interface HelpOutput {
	berry: number;
	yield: IngredientYield;
}

/**
 * A main skill that gives a random team member (itself included) extra helps: Extra Helpful S, and Skillful
 * Help S, whose target may also trigger its own main skill once (a roll of its skill chance, `bonusRolls` times).
 */
export interface ExtraHelpSource {
	/** Extra helps given per day, to all targets together. */
	helpsPerDay: number;
	triggersPerDay: number;
	/** Rolls of the target's skill chance for a bonus skill trigger (0 for Extra Helpful S). */
	bonusRolls: number;
}

export const emptyYieldDetail: YieldDetail = { help: {}, skill: {}, total: {}, berryStrength: 0, skillStrength: 0, skillsPerDay: 0, skillValue: 0 };

/**
 * One extra help: a regular help without the bag's limit, so a berry help's berries or an ingredient help's
 * ingredients, at this Pokémon's chances (as pokesleep-tool's team simulation draws it).
 */
function helpOutput(result: StrengthResult): HelpOutput {
	const out: HelpOutput = { berry: result.berryRate * result.berryCountPerNormalHelp * result.berry1Strength, yield: {} };
	if (result.ingHelpCount > 0) {
		for (const ing of result.ingredients) {
			if (ing.count > 0) out.yield[ing.name] = (out.yield[ing.name] ?? 0) + (ing.count / result.ingHelpCount) * result.ingRate;
		}
	}
	return out;
}

/** Extra helps the main skill gives the team. */
function extraHelpSource(iv: PokemonIv, result: StrengthResult): ExtraHelpSource | undefined {
	const skill = iv.versatileSkill;
	if (skill !== "Extra Helpful S" && skill !== "Skillful Help S") return undefined;
	const level = Math.min(iv.skillLevel, getMaxSkillLevel(skill));
	return {
		helpsPerDay: result.skillValue,
		triggersPerDay: result.skillCount,
		bonusRolls: skill === "Skillful Help S" ? getSkillSubValue(skill, level) : 0,
	};
}

/** Skills whose strength comes from ingredients or the pot; their value is counted through the dish instead. */
function isCookingSkill(skill: string): boolean {
	return skill.startsWith("Ingredient Magnet") || skill.startsWith("Ingredient Draw") || skill.startsWith("Cooking ");
}

/** Ingredients that Ingredient Magnet S can give (all known ingredients, as in pokesleep-tool). */
const magnetPool = IngredientNames.filter((name) => !name.startsWith("unknown"));

function addSpread(out: IngredientYield, pool: IngredientName[], amount: number) {
	if (amount <= 0 || pool.length === 0) return;
	for (const name of pool) {
		out[name] = (out[name] ?? 0) + amount / pool.length;
	}
}

/**
 * Splits the main skill's expected ingredient output (as computed by pokesleep-tool) by ingredient.
 * Random ingredients are assumed to be evenly distributed over the skill's pool.
 * Skills that copy other skills (Metronome, Skill Copy) are not counted.
 */
function skillIngredients(iv: PokemonIv, result: StrengthResult): IngredientYield {
	const out: IngredientYield = {};
	switch (iv.versatileSkill) {
		case "Ingredient Magnet S":
		case "Ingredient Magnet S (Present)":
		case "Cooking Assist S (Bulk Up)":
			addSpread(out, magnetPool, result.skillValue);
			break;
		case "Ingredient Magnet S (Plus)":
			addSpread(out, magnetPool, result.skillValue);
			addSpread(out, [iv.pokemon.ing1.name], result.skillValue2);
			break;
		case "Ingredient Draw S":
		case "Ingredient Draw S (Super Luck)":
		case "Ingredient Draw S (Hyper Cutter)":
			addSpread(out, getIngredientDrawIngredients(iv.pokemon), result.skillValue);
			break;
	}
	return out;
}

/**
 * Extra Tasty chance from the main skill. Tasty Chance S's per-trigger value is its main value;
 * Bulk Up and Mystical Fire raise it as their secondary effect.
 */
function tastySource(iv: PokemonIv, result: StrengthResult): TastySource | undefined {
	switch (iv.versatileSkill) {
		case "Tasty Chance S":
			return { perTrigger: result.skillValuePerTrigger, triggersPerDay: result.skillCount };
		case "Cooking Assist S (Bulk Up)":
		case "Cooking Advance S (Mystical Fire)":
			return { perTrigger: result.skillValuePerTrigger2, triggersPerDay: result.skillCount };
	}
	return undefined;
}

/** Energy restored by the main skill. Energizing Cheer heals one random member, so 1/5 each on average. */
function healSource(iv: PokemonIv, result: StrengthResult): HealSource | undefined {
	const triggersPerDay = result.skillCount;
	const value = result.skillValuePerTrigger;
	const skill = iv.versatileSkill;
	if (skill.startsWith("Energy for Everyone S")) return { team: value, self: 0, triggersPerDay };
	if (skill.startsWith("Energizing Cheer S")) return { team: value / 5, self: 0, triggersPerDay };
	if (skill.startsWith("Charge Energy S")) {
		// pokesleep-tool's value already includes this Pokémon's nature; restores apply it again.
		return { team: 0, self: value / iv.nature.energyRecoveryFactor, triggersPerDay };
	}
	return undefined;
}

/**
 * Expected ingredients and strength per day, using pokesleep-tool's model plus the given options.
 * `heal` is the energy restored by healers during the day; it only matters with simulated energy.
 * `helpers` is how many teammates (0–4, whole numbers) have Helping Bonus; the Pokémon's own Helping
 * Bonus is always counted. See {@link withHelpers} for shares of the time.
 */
export function dailyIngredientYieldDetail(
	entry: BoxEntry,
	options: YieldOptions = defaultYieldOptions,
	strength: StrengthOptions = defaultStrengthOptions,
	heal?: Heal,
	helpers = 0,
): YieldDetail {
	const iv = toPokemonIv(entry);
	const favorites = strength.favorites;
	const param = createStrengthParameter({
		period: 24,
		isGoodCampTicketSet: options.campTicket,
		isEnergyAlwaysFull: options.energy !== "simulated",
		sleepScore: Math.min(100, Math.max(0, options.sleepScore ?? defaultYieldOptions.sleepScore)),
		e4eCount: heal?.count ?? 0,
		e4eEnergy: heal?.energy ?? 0,
		addHelpingBonusEffect: false,
		helpBonusCount: Math.min(maxHelpers, Math.max(0, Math.round(helpers))) as 0 | 1 | 2 | 3 | 4,
		fieldBonus: strength.fieldBonus,
		// Field 0 (Greengrass Isle) lets the favorite berries be chosen freely; an Expert Mode island has its own rules.
		fieldIndex:
			favorites === "none" ? noFavoriteFieldIndex : favorites === "all" ? allFavoriteFieldIndex : (strength.expert?.field ?? 0),
		...(Array.isArray(favorites) && { favoriteType: favorites }),
		...(Array.isArray(favorites) && strength.expert && { expertEffect: strength.expert.effect }),
		...(!options.inventoryLimit && { tapFrequencyAwake: AlwaysTap, tapFrequencyAsleep: AlwaysTap }),
		// The event bonus that applies (none, this week's, or the user's own), applied by the model.
		...eventParameter(options),
	});
	const result = new PokemonStrength(iv, param).calculate();
	const help: IngredientYield = {};
	for (const ing of result.ingredients) {
		if (ing.count > 0) {
			help[ing.name] = (help[ing.name] ?? 0) + ing.count;
		}
	}
	const skill = skillIngredients(iv, result);
	const extraHelps = extraHelpSource(iv, result);
	const total: IngredientYield = { ...help };
	for (const [name, n] of Object.entries(skill) as [IngredientName, number][]) {
		total[name] = (total[name] ?? 0) + n;
	}
	return {
		help,
		skill,
		total,
		tasty: tastySource(iv, result),
		heal: healSource(iv, result),
		berryStrength: result.berryTotalStrength,
		skillStrength: isCookingSkill(iv.versatileSkill) ? 0 : result.skillStrength + result.skillStrength2,
		skillsPerDay: result.skillCount,
		skillValue: result.skillValue,
		...(iv.hasHelpingBonusInActiveSubSkills && { helpingBonus: true }),
		perHelp: helpOutput(result),
		skillRate: result.skillRate,
		...(extraHelps && { extraHelps }),
	};
}

/** Most rounds of recounting a healer's triggers with the healing they give (see {@link settleHeal}). */
export const maxHealRounds = 12;
/** Trigger counts closer than this (per day) are taken as settled. */
export const healSettled = 0.005;

/**
 * A healer's output when its own triggers heal it, and `others` heal it too: healing makes it help faster,
 * so it triggers more and heals more. Recounted until its trigger count stops changing (2–5 rounds).
 * `at` gives its output when it receives a heal; `start` is its output to start from.
 */
export function settleHeal(at: (heal: Heal | undefined) => YieldDetail, start: YieldDetail, others: HealSource[] = []): YieldDetail {
	let d = start;
	for (let round = 0; round < maxHealRounds && d.heal; round++) {
		const own = d.heal;
		const next = at(healFor([...others, own], own));
		if (!next.heal) return next;
		d = next;
		if (Math.abs(next.heal.triggersPerDay - own.triggersPerDay) < healSettled) break;
	}
	return d;
}

/**
 * Yields of a Pokémon on its own: with simulated energy, healed only by its own skill, its triggers counted
 * with that healing (see {@link settleHeal}).
 */
export function soloYieldDetail(
	entry: BoxEntry,
	options: YieldOptions = defaultYieldOptions,
	strength: StrengthOptions = defaultStrengthOptions,
	helpers = 0,
): YieldDetail {
	const d = dailyIngredientYieldDetail(entry, options, strength, undefined, helpers);
	if (options.energy !== "simulated" || !d.heal) return d;
	return settleHeal((heal) => dailyIngredientYieldDetail(entry, options, strength, heal, helpers), d);
}

/** Most teammates with Helping Bonus a Pokémon can have. */
export const maxHelpers = 4;

/** Helping Bonus helps each teammate 5% faster: 1/0.95 − 1 ≈ 5.3% more helps (before the 35% speed cap). */
export const helpingBonusRate = 1 / 0.95 - 1;

function lerpYield(a: IngredientYield, b: IngredientYield, t: number): IngredientYield {
	const out: IngredientYield = {};
	for (const name of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<IngredientName>) {
		out[name] = (a[name] ?? 0) * (1 - t) + (b[name] ?? 0) * t;
	}
	return out;
}

function lerpTriggers<T extends { triggersPerDay: number }>(a: T | undefined, b: T | undefined, t: number): T | undefined {
	return a && b ? { ...a, triggersPerDay: a.triggersPerDay * (1 - t) + b.triggersPerDay * t } : a;
}

/**
 * A Pokémon's output with `helpers` teammates' worth of Helping Bonus (0–4, possibly fractional when
 * those teammates are on the team only part of the time): interpolated between the whole numbers either
 * side, as the time-average of having one more or one fewer. `at(k)` gives the output for k helpers.
 */
export function withHelpers(at: (helpers: number) => YieldDetail, helpers: number): YieldDetail {
	const h = Math.min(maxHelpers, Math.max(0, helpers));
	const lo = Math.floor(h + 1e-9);
	const t = h - lo;
	const a = at(lo);
	if (t < 1e-9) return a;
	const b = at(Math.min(maxHelpers, lo + 1));
	const mix = (x: number, y: number) => x * (1 - t) + y * t;
	return {
		...a,
		help: lerpYield(a.help, b.help, t),
		skill: lerpYield(a.skill, b.skill, t),
		total: lerpYield(a.total, b.total, t),
		berryStrength: mix(a.berryStrength, b.berryStrength),
		skillStrength: mix(a.skillStrength, b.skillStrength),
		skillsPerDay: mix(a.skillsPerDay, b.skillsPerDay),
		skillValue: mix(a.skillValue, b.skillValue),
		...(a.tasty && { tasty: lerpTriggers(a.tasty, b.tasty, t) }),
		...(a.heal && { heal: lerpTriggers(a.heal, b.heal, t) }),
		...(a.perHelp && b.perHelp && { perHelp: { berry: mix(a.perHelp.berry, b.perHelp.berry), yield: lerpYield(a.perHelp.yield, b.perHelp.yield, t) } }),
		...(a.extraHelps &&
			b.extraHelps && {
				extraHelps: {
					...a.extraHelps,
					helpsPerDay: mix(a.extraHelps.helpsPerDay, b.extraHelps.helpsPerDay),
					triggersPerDay: mix(a.extraHelps.triggersPerDay, b.extraHelps.triggersPerDay),
				},
			}),
	};
}

export function dailyIngredientYield(entry: BoxEntry, options: YieldOptions = defaultYieldOptions): IngredientYield {
	return dailyIngredientYieldDetail(entry, options).total;
}
