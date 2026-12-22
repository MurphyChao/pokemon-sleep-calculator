/**
 * Energy (strength) solver: the team that earns the most strength per day while cooking one target
 * dish at every meal, within 5 team slots. As in the slot solver, a Pokémon can use part of a slot:
 * it is on the team that share of the time (swapped with others), so more than 5 Pokémon can take part.
 * Every share is 0 or at least a fifth of the time ({@link minTeamShare}): smaller ones aren't worth following.
 *
 * Daily strength = berries + strength skills + dishes, where
 * - dishes = 3 meals × coverage × dish strength × the average Extra Tasty multiplier,
 * - coverage = the share of meals the team can gather the dish's ingredients for
 *   (the scarcest ingredient's supply ÷ demand, at most 1). Leftovers are assumed to be
 *   stockpiled, so 90% of the ingredients means 90% of the meals.
 * Meals that can't be cooked, and ingredients the dish doesn't use, add nothing.
 */
import type { IngredientName } from "../vendor/pokesleep-tool/data/pokemons";
import { ingredientStrength } from "../vendor/pokesleep-tool/util/PokemonRp";
import { recipeLevelBonus } from "../vendor/pokesleep-tool/util/PokemonStrength";
import { mealsPerDay, type Recipe } from "./recipes";
import { helperLevels, simplexMax, simplexMaxGeneral } from "./slots";
import { candidateThresholds, extraTasty, type SwapPolicyResult, swapPolicy, type TastySource } from "./tasty";
import {
	type ExtraHelpSource,
	type Heal,
	type HealSource,
	type HelpOutput,
	healFor,
	healSettled,
	type IngredientYield,
	maxHealRounds,
	maxHelpers,
} from "./yield";

export const maxRecipeLevel = Math.max(...Object.keys(recipeLevelBonus).map(Number));

export interface EnergyMember {
	id: string;
	/** Ingredients per day (all kinds; only the recipe's count). */
	yield: IngredientYield;
	/** Berry strength per day. */
	berry: number;
	/** Strength skill output per day. */
	skill: number;
	tasty?: TastySource;
	/** Set if the main skill restores energy. */
	heal?: HealSource;
	/**
	 * With simulated energy: this member's output when it receives `heal` during the day.
	 * Absent when energy is always full (healing changes nothing).
	 */
	at?: (heal: Heal | undefined) => EnergyMember;
	/** Set if it has Helping Bonus: every teammate helps 5% faster. */
	helpingBonus?: boolean;
	/** This member's output with this many teammates' worth of Helping Bonus (0–4, can be fractional). */
	withHelpers?: (helpers: number) => EnergyMember;
	/** What one extra help from a teammate brings it. */
	perHelp?: HelpOutput;
	/** What one more main skill trigger brings it (strength and ingredients; not its healing or Extra Tasty). */
	perTrigger?: { skill: number; yield: IngredientYield };
	/** Chance (0–1) that one of its helps triggers its main skill. */
	skillRate?: number;
	/**
	 * Set if its main skill gives a random team member extra helps (Extra Helpful S, Skillful Help S). Their
	 * value is in the members who get them ({@link withExtraHelps}), not in this member's `skill`.
	 */
	extraHelps?: ExtraHelpSource;
}

/** Team members a skill that picks a random member chooses from (the team always has 5 slots). */
const teamSize = 5;

/**
 * A member as it performs with the extra helps of these sources (shares of the time already applied to their
 * triggers): a fifth of each source's extra helps on average, each one bringing berries and ingredients as
 * its own help does, and for Skillful Help S, a chance of one more trigger of its own main skill each time it's
 * picked. Effects of that trigger on the team (more healing, more extra helps) aren't counted again.
 */
export function withExtraHelps(m: EnergyMember, sources: ExtraHelpSource[]): EnergyMember {
	let helps = 0;
	let triggers = 0;
	for (const s of sources) {
		helps += s.helpsPerDay / teamSize;
		if (s.bonusRolls > 0 && m.skillRate) triggers += (s.triggersPerDay / teamSize) * (1 - (1 - m.skillRate) ** s.bonusRolls);
	}
	if (helps <= 0 && triggers <= 0) return m;
	const yieldOut: IngredientYield = { ...m.yield };
	const add = (y: IngredientYield | undefined, n: number) => {
		for (const [ing, v] of Object.entries(y ?? {}) as [IngredientName, number][]) yieldOut[ing] = (yieldOut[ing] ?? 0) + v * n;
	};
	add(m.perHelp?.yield, helps);
	add(m.perTrigger?.yield, triggers);
	return {
		...m,
		yield: yieldOut,
		berry: m.berry + helps * (m.perHelp?.berry ?? 0),
		skill: m.skill + triggers * (m.perTrigger?.skill ?? 0),
		...(m.tasty && triggers > 0 && { tasty: { ...m.tasty, triggersPerDay: m.tasty.triggersPerDay + triggers } }),
	};
}

/** The extra help sources among team members on the team for these shares of the time. */
export function weightedExtraHelps(team: { member: EnergyMember; share: number }[]): ExtraHelpSource[] {
	return team.flatMap(({ member, share }) =>
		member.extraHelps && share > 0
			? [{ ...member.extraHelps, helpsPerDay: member.extraHelps.helpsPerDay * share, triggersPerDay: member.extraHelps.triggersPerDay * share }]
			: [],
	);
}

/** A member's output when the team's Helping Bonus Pokémon fill `helpers` slots (its own doesn't count). */
export function helpedMember(m: EnergyMember, helpers: number): EnergyMember {
	if (!m.withHelpers || helpers <= 0) return m;
	return m.withHelpers(Math.min(maxHelpers, m.helpingBonus ? Math.max(0, helpers - 1) : helpers));
}

const healsTeam = (m: EnergyMember) => !!m.at && !!m.heal && m.heal.team > 0;
const givesExtraHelps = (m: EnergyMember) => !!m.extraHelps && m.extraHelps.helpsPerDay > 0;

/** Members as they perform on a team whose team-wide healers are `healers` (plus their own self-healing). */
export function resolveMembers(members: EnergyMember[], healers: HealSource[]): EnergyMember[] {
	return members.map((m) => (m.at ? m.at(healFor(healers, m.heal)) : m));
}

/** Team-wide heal sources among `team`. */
export function teamHealSources(team: EnergyMember[]): HealSource[] {
	return team.filter(healsTeam).map((m) => m.heal as HealSource);
}

/** Team-wide heal sources of a team whose members are on it part of the time (triggers scaled by share). */
export function weightedHealSources(team: { member: EnergyMember; share: number }[]): HealSource[] {
	return team
		.filter((e) => healsTeam(e.member) && e.share > 0)
		.map((e) => ({ ...(e.member.heal as HealSource), triggersPerDay: (e.member.heal as HealSource).triggersPerDay * e.share }));
}

/**
 * Team-wide heal sources of a team whose members are on it for the given shares of the time, each healer's
 * triggers counted as it performs when the team's healing (its own included) reaches it: healing makes it
 * help faster, so it heals more. Recounted until the trigger counts stop changing (2–5 rounds).
 */
export function settledHeals(team: { member: EnergyMember; share: number }[], helpers = 0): HealSource[] {
	const healers = team.filter((e) => healsTeam(e.member) && e.share > 0);
	const heal = (m: EnergyMember, share: number) => scaled(helpedMember(m, helpers).heal as HealSource, share);
	let heals = healers.map((e) => heal(e.member, e.share));
	for (let round = 0; round < maxHealRounds && heals.length > 0; round++) {
		const next = healers.map((e, i) => {
			const healed = (e.member.at as NonNullable<EnergyMember["at"]>)(healFor(heals, e.member.heal));
			return healsTeam(healed) ? heal(healed, e.share) : heals[i];
		});
		const settled = next.every((h, i) => Math.abs(h.triggersPerDay - heals[i].triggersPerDay) < healSettled);
		heals = next;
		if (settled) break;
	}
	return heals;
}

/** A team's members as they perform together, healed by the team's own healers. */
export function resolveTeam(team: EnergyMember[]): EnergyMember[] {
	return resolveMembers(team, teamHealSources(team));
}

/** Strength of one dish (not Extra Tasty), as the game computes it before rounding. */
export function dishStrength(recipe: Recipe, recipeLevel: number, fieldBonus: number): number {
	const base = (Object.entries(recipe.ingredients) as [IngredientName, number][]).reduce(
		(sum, [ing, n]) => sum + n * ingredientStrength[ing],
		0,
	);
	const level = Math.min(maxRecipeLevel, Math.max(1, Math.round(recipeLevel)));
	return base * (1 + recipe.bonus / 100) * (1 + (recipeLevelBonus[level] ?? 0) / 100) * (1 + fieldBonus / 100);
}

export interface TeamEnergy {
	berry: number;
	skill: number;
	/** Share of meals the dish can be cooked (0–1). */
	coverage: number;
	/** Expected multiplier from Extra Tasty, averaged over the week. */
	tastyMultiplier: number;
	/** Dish strength per day. */
	dish: number;
	total: number;
}

export interface EnergyProblem {
	recipe: Recipe;
	/** Strength of one regular dish. */
	dishStrength: number;
}

const tastyCache = new Map<string, number>();
function weekMultiplier(sources: TastySource[]): number {
	const key = sources
		.map((s) => `${s.perTrigger}:${s.triggersPerDay}`)
		.sort()
		.join("|");
	let v = tastyCache.get(key);
	if (v === undefined) {
		v = extraTasty(sources).weekMultiplier;
		if (tastyCache.size > 5000) tastyCache.clear();
		tastyCache.set(key, v);
	}
	return v;
}

/** A team member and the share of the time it is on the team (its slot used, 0–1). */
export interface TeamEntry {
	member: EnergyMember;
	share: number;
}

/** A skill source active only `share` of the time: its triggers scale down accordingly. */
function scaled<T extends { triggersPerDay: number }>(source: T, share: number): T {
	return { ...source, triggersPerDay: source.triggersPerDay * share };
}

/** Strength per day of a team whose members are on it for the given shares of the time. */
export function weightedEnergy(team: TeamEntry[], problem: EnergyProblem): TeamEnergy {
	let berry = 0;
	let skill = 0;
	for (const { member, share } of team) {
		berry += share * member.berry;
		skill += share * member.skill;
	}
	let coverage = 1;
	for (const [ing, n] of Object.entries(problem.recipe.ingredients) as [IngredientName, number][]) {
		const supply = team.reduce((a, { member, share }) => a + share * (member.yield[ing] ?? 0), 0);
		coverage = Math.min(coverage, supply / (n * mealsPerDay));
	}
	const tastyMultiplier = weekMultiplier(
		team.flatMap(({ member, share }) => (member.tasty && share > 0 ? [scaled(member.tasty, share)] : [])),
	);
	const dish = mealsPerDay * coverage * problem.dishStrength * tastyMultiplier;
	return { berry, skill, coverage, tastyMultiplier, dish, total: berry + skill + dish };
}

/** Strength per day of a team whose members are all on it full time. */
export function teamEnergy(team: EnergyMember[], problem: EnergyProblem): TeamEnergy {
	return weightedEnergy(
		team.map((member) => ({ member, share: 1 })),
		problem,
	);
}

export interface BestTeam {
	/** Members with a share above 0, pinned first, then by share. */
	ids: string[];
	/** Share of the time each member is on the team (slot used, 0–1). */
	usage: Map<string, number>;
	/** Slots used in total (at most the slot limit). */
	slots: number;
	energy: TeamEnergy;
	/** The team's members as they perform together (healing and Helping Bonus applied), with their shares. */
	entries: TeamEntry[];
	/** Helping Bonus the team counts on: slots its Helping Bonus members fill at least (see bestEnergyTeam). */
	helpers: number;
}

/** Shares tried for Extra Tasty Pokémon and healers, whose effect isn't linear in their share. */
const specialLevels = [0, 0.5, 1];
/** Shares tried when refining the best combination one member at a time. */
const refineLevels = [0, 0.25, 0.5, 0.75, 1];
/** Above this many combinations of those levels, only 0 and 1 are tried (then refined). */
const maxSpecialCombos = 243;
const eps = 1e-7;
/** Shares below this are dropped (rounding noise of the LP: real shares are 0 or at least minTeamShare). */
const minShare = 0.005;
/** The smallest share a member can have: a fifth of the time. Anything less isn't a swap worth following. */
export const minTeamShare = 0.2;
/** LPs solved per combination before the best solution found so far is taken. */
const maxBranchNodes = 200;

/**
 * Drops members whose share can always move to others without losing strength: at least `free`
 * other members are at least as good in berries + skills and every recipe ingredient, so together
 * they always have room (shares ≤ 1, at most `free` slots in total) to take over its share.
 */
function prune(pool: EnergyMember[], ings: [IngredientName, number][], free: number): EnergyMember[] {
	const need = Math.ceil(free - eps);
	const score = (m: EnergyMember) => m.berry + m.skill;
	const geq = (a: EnergyMember, b: EnergyMember) => {
		if (score(a) < score(b)) return false;
		for (const [i] of ings) if ((a.yield[i] ?? 0) < (b.yield[i] ?? 0)) return false;
		return true;
	};
	return pool.filter((b, bi) => {
		// Helping Bonus's value to the team isn't in the score, so those members are always kept.
		if (b.helpingBonus) return true;
		let dominators = 0;
		for (let ai = 0; ai < pool.length && dominators < need; ai++) {
			if (ai === bi) continue;
			const a = pool[ai];
			// Ties are broken by position so that identical members don't eliminate each other.
			if (geq(a, b) && (!geq(b, a) || ai < bi)) dominators++;
		}
		return dominators < need;
	});
}

/** Level combinations within the budget, with at most `maxOn` members above 0. */
function levelCombos(count: number, levels: number[], budget: number, maxOn = count): number[][] {
	let out: number[][] = [[]];
	for (let i = 0; i < count; i++) {
		const next: number[][] = [];
		for (const combo of out) {
			const used = combo.reduce((a, b) => a + b, 0);
			const on = combo.filter((l) => l > 0).length;
			for (const l of levels) if (used + l <= budget + eps && (l === 0 || on < maxOn)) next.push([...combo, l]);
		}
		out = next;
	}
	return out;
}

/**
 * Best use of `slots` team slots: `pinned` members always take a full slot, `excluded` never play.
 *
 * Linear program over each member's share (0–1) of a slot: maximize berries + skills + dish, where the
 * dish is cooked for the share of meals the scarcest ingredient allows. Extra Tasty Pokémon and (with
 * simulated energy) team healers aren't linear in their share, so they are tried at 0, ½ and full time
 * (only 0 and full with more than 5 of them), with every other member's output recomputed for that
 * healing and the LP filling the remaining slots; the best combination is then refined in quarter steps.
 *
 * Helping Bonus makes everyone's output depend on the team, so with members that have it, each team
 * total H of helperLevels is tried: every member's output is counted with H's worth of Helping Bonus
 * (members with it count the others only), the Helping Bonus members must fill at least H slots between
 * them, and the strongest result over all H wins. Using more Helping Bonus than H only helps, so every
 * result is achievable. An H whose upper bound (strengthBound) can't beat the best team so far is skipped.
 */
export function bestEnergyTeam(
	members: EnergyMember[],
	problem: EnergyProblem,
	pinned: string[] = [],
	excluded: string[] = [],
	slots = 5,
): BestTeam {
	const withBonus = members.filter(
		(m) => m.helpingBonus && m.withHelpers && (pinned.includes(m.id) || !excluded.includes(m.id)),
	).length;
	// Every combination of Extra Tasty and healer shares is tried without Helping Bonus; with it, the
	// search starts from the best combinations found so far and refines them, which is much faster.
	const first = bestEnergyTeamWith(members, problem, pinned, excluded, slots, 0) as BestTeamWithCombo;
	let best = first;
	for (const helpers of helperLevels(withBonus).slice(1)) {
		const bound = strengthBound(members, problem, pinned, excluded, slots, helpers);
		if (bound <= best.energy.total + 1e-6) continue;
		const starts = best === first ? [first.combo] : [first.combo, best.combo];
		const team = bestEnergyTeamWith(members, problem, pinned, excluded, slots, helpers, starts);
		if (team && team.energy.total > best.energy.total + 1e-6) best = team;
	}
	const { combo: _, ...team } = best;
	return team;
}

/**
 * A strength no team counting on `helpers` slots of Helping Bonus can beat: every member's share is free
 * (0–1, no minimum), and the dish gets the Extra Tasty multiplier of as many copies of the strongest Extra
 * Tasty Pokémon (most per trigger, most triggers) as there are slots, and every member the extra helps of as
 * many copies of the strongest Extra Helpful / Skillful Help Pokémon. Infinite when healers change the
 * others' output, since more healing isn't known to always help.
 */
function strengthBound(
	members: EnergyMember[],
	problem: EnergyProblem,
	pinned: string[],
	excluded: string[],
	slots: number,
	helpers: number,
): number {
	const candidates = members.filter((m) => pinned.includes(m.id) || !excluded.includes(m.id));
	if (candidates.some(healsTeam)) return Number.POSITIVE_INFINITY;
	const ings = Object.entries(problem.recipe.ingredients) as [IngredientName, number][];
	// Every member gets the most extra helps any team could give: a full team of the strongest giver.
	const givers = candidates.filter(givesExtraHelps).map((m) => helpedMember(m, helpers).extraHelps as ExtraHelpSource);
	const strongestGiver: ExtraHelpSource = {
		helpsPerDay: Math.max(0, ...givers.map((s) => s.helpsPerDay)),
		triggersPerDay: Math.max(0, ...givers.map((s) => s.triggersPerDay)),
		bonusRolls: Math.max(0, ...givers.map((s) => s.bonusRolls)),
	};
	const extra = Array.from({ length: Math.min(slots, givers.length) }, () => strongestGiver);
	const helped = candidates.map((m) => withExtraHelps(helpedMember(m, helpers), extra));
	const pinnedIds = helped.filter((m) => pinned.includes(m.id)).slice(0, slots).map((m) => m.id);
	const fixed = helped.filter((m) => pinnedIds.includes(m.id)).map((member) => ({ member, share: 1 }));
	const pool = helped.filter((m) => !pinnedIds.includes(m.id));
	const free = slots - fixed.length;
	const tasty = pool.flatMap((m) => (m.tasty ? [m.tasty] : []));
	const strongest: TastySource = {
		perTrigger: Math.max(0, ...tasty.map((t) => t.perTrigger)),
		triggersPerDay: Math.max(0, ...tasty.map((t) => t.triggersPerDay)),
	};
	const multiplier = weekMultiplier([
		...fixed.flatMap(({ member }) => (member.tasty ? [member.tasty] : [])),
		...Array.from({ length: Math.min(Math.floor(free + eps), tasty.length) }, () => strongest),
	]);
	const bonusNeed = helpers - fixed.filter((e) => e.member.helpingBonus).length;
	const lp = solveShares(fixed, pool, free, mealsPerDay * problem.dishStrength * multiplier, ings, bonusNeed);
	if (!lp) return Number.NEGATIVE_INFINITY;
	return lp.value + fixed.reduce((a, { member }) => a + member.berry + member.skill, 0);
}

type BestTeamWithCombo = BestTeam & { combo: number[] };

/**
 * {@link bestEnergyTeam} for one Helping Bonus total `helpers`; undefined if the Helping Bonus members
 * can't fill that many slots. With `starts`, only those combinations of special members' shares are
 * tried before refining, instead of all of them.
 */
function bestEnergyTeamWith(
	members: EnergyMember[],
	problem: EnergyProblem,
	pinned: string[],
	excluded: string[],
	slots: number,
	helpers: number,
	starts?: number[][],
): BestTeamWithCombo | undefined {
	const ings = Object.entries(problem.recipe.ingredients) as [IngredientName, number][];
	const candidates = members.filter((m) => pinned.includes(m.id) || !excluded.includes(m.id));
	const isSpecial = (m: EnergyMember) => !!m.tasty || healsTeam(m) || givesExtraHelps(m);
	const pinnedMembers = candidates.filter((m) => pinned.includes(m.id)).slice(0, slots);
	const pinnedIds = pinnedMembers.map((m) => m.id);
	const special = candidates.filter((m) => isSpecial(m) && !pinnedIds.includes(m.id));
	const regular = candidates.filter((m) => !isSpecial(m) && !pinnedIds.includes(m.id));
	const budget = slots - pinnedMembers.length;
	const levels = specialLevels.length ** special.length <= maxSpecialCombos ? specialLevels : [0, 1];
	const combos = starts ?? levelCombos(special.length, levels, budget);

	type Candidate = { energy: TeamEnergy; entries: TeamEntry[]; combo: number[]; feasible: boolean };
	// Each combination is solved first without the minimum share (cheap, and never weaker), and with it
	// only when that could beat the best team found so far.
	const seen = [new Map<string, Candidate>(), new Map<string, Candidate>()];
	const evaluateWith = (combo: number[], strict: boolean): Candidate => {
		const cache = seen[Number(strict)];
		const key = combo.join(",");
		const hit = cache.get(key);
		if (hit) return hit;
		const c = evaluateCombo(combo, strict);
		cache.set(key, c);
		return c;
	};
	/** The combination with the minimum share, or undefined if it can't beat `bar`. */
	const evaluate = (combo: number[], bar: number): Candidate | undefined => {
		if (evaluateWith(combo, false).energy.total <= bar + 1e-6) return undefined;
		return evaluateWith(combo, true);
	};
	/**
	 * The regular members as they perform with these healers and this Helping Bonus, without those that can
	 * always give way (see prune); the same for every combination with the same healing, so made once.
	 */
	const pools = new Map<string, EnergyMember[]>();
	const regularPool = (heals: HealSource[], free: number, extra: ExtraHelpSource[]): EnergyMember[] => {
		const key = [
			free.toFixed(6),
			heals.map((h) => `${h.team},${h.self},${h.triggersPerDay}`).join(";"),
			extra.map((s) => `${s.helpsPerDay},${s.triggersPerDay},${s.bonusRolls}`).join(";"),
		].join("|");
		let pool = pools.get(key);
		if (!pool) {
			pool = prune(
				resolveMembers(regular, heals).map((m) => withExtraHelps(helpedMember(m, helpers), extra)),
				ings,
				free,
			);
			pools.set(key, pool);
		}
		return pool;
	};
	const evaluateCombo = (combo: number[], strict: boolean): Candidate => {
		const fixedRaw: { member: EnergyMember; share: number }[] = [
			...pinnedMembers.map((member) => ({ member, share: 1 })),
			...special.map((member, i) => ({ member, share: combo[i] })).filter((e) => e.share > 0),
		];
		const heals = settledHeals(fixedRaw, helpers);
		const helped = fixedRaw.map((e) => ({ member: helpedMember(resolveMembers([e.member], heals)[0], helpers), share: e.share }));
		const extra = weightedExtraHelps(helped);
		const fixed = helped.map((e) => ({ member: withExtraHelps(e.member, extra), share: e.share }));
		const free = budget - combo.reduce((a, b) => a + b, 0);
		const pool = regularPool(heals, free, extra);
		const bonusNeed = helpers - fixed.reduce((a, e) => a + (e.member.helpingBonus ? e.share : 0), 0);
		const tastyMultiplier = weekMultiplier(
			fixed.flatMap(({ member, share }) => (member.tasty ? [scaled(member.tasty, share)] : [])),
		);
		const dishPerDay = mealsPerDay * problem.dishStrength * tastyMultiplier;
		const shares = strict
			? solveMinShares(fixed, pool, free, dishPerDay, ings, bonusNeed)
			: solveShares(fixed, pool, free, dishPerDay, ings, bonusNeed)?.shares;
		if (!shares) return { energy: { ...noEnergy }, entries: fixed, combo, feasible: false };
		const entries = [...fixed, ...pool.map((member, i) => ({ member, share: shares[i] })).filter((e) => e.share > minShare)];
		return { energy: weightedEnergy(entries, problem), entries, combo, feasible: true };
	};

	let best: Candidate | undefined;
	const bar = () => best?.energy.total ?? Number.NEGATIVE_INFINITY;
	// Strongest without the minimum first, so that the bar rises early.
	const ordered = [...combos].sort((a, b) => evaluateWith(b, false).energy.total - evaluateWith(a, false).energy.total);
	for (const combo of ordered) {
		const c = evaluate(combo, bar());
		if (c && (!best || c.energy.total > best.energy.total + 1e-6)) best = c;
	}
	// Every combination is infeasible: keep one so that the result says so.
	if (!best) best = evaluateWith(ordered[0] ?? [], true);
	// Refine: move one special member's share at a time to another quarter step while that improves.
	for (let improved = special.length > 0; improved; ) {
		improved = false;
		const current = best as Candidate;
		for (let i = 0; i < special.length; i++) {
			for (const level of refineLevels) {
				if (Math.abs(level - current.combo[i]) < eps) continue;
				const combo = [...current.combo];
				combo[i] = level;
				if (combo.reduce((a, b) => a + b, 0) > budget + eps) continue;
				const c = evaluate(combo, bar());
				if (c && c.energy.total > (best as Candidate).energy.total + 1e-6) {
					best = c;
					improved = true;
				}
			}
		}
	}
	if (!best?.feasible) return undefined;
	const result = best;
	const entries = [...result.entries].sort(
		(a, b) =>
			Number(pinnedIds.includes(b.member.id)) - Number(pinnedIds.includes(a.member.id)) || b.share - a.share,
	);
	return {
		ids: entries.map((e) => e.member.id),
		usage: new Map(entries.map((e) => [e.member.id, e.share])),
		slots: entries.reduce((a, e) => a + e.share, 0),
		energy: result.energy,
		entries,
		helpers,
		combo: result.combo,
	};
}

/** Score of a combination that can't meet its Helping Bonus total. */
const noEnergy: TeamEnergy = {
	berry: 0,
	skill: 0,
	coverage: 0,
	tastyMultiplier: 1,
	dish: 0,
	total: Number.NEGATIVE_INFINITY,
};

/**
 * {@link solveShares} with every share either 0 or at least {@link minTeamShare}: branch and bound,
 * splitting on a share that falls in between into "off the team" and "at least minTeamShare".
 * Null if the Helping Bonus members can't fill `bonusNeed` slots.
 */
function solveMinShares(
	fixed: TeamEntry[],
	pool: EnergyMember[],
	free: number,
	dishPerDay: number,
	ings: [IngredientName, number][],
	bonusNeed = 0,
): number[] | null {
	let best: { value: number; shares: number[] } | null = null;
	const stack: { lower: number[]; upper: number[] }[] = [{ lower: pool.map(() => 0), upper: pool.map(() => 1) }];
	for (let nodes = 0; stack.length > 0 && nodes < maxBranchNodes; nodes++) {
		const { lower, upper } = stack.pop() as { lower: number[]; upper: number[] };
		const lp = solveShares(fixed, pool, free, dishPerDay, ings, bonusNeed, lower, upper);
		if (!lp || (best && lp.value <= best.value + 1e-6)) continue;
		// The share furthest inside (0, minTeamShare) is split first.
		let split = -1;
		let depth = 0;
		lp.shares.forEach((x, i) => {
			const d = Math.min(x, minTeamShare - x);
			if (d > eps && d > depth) {
				split = i;
				depth = d;
			}
		});
		if (split < 0) {
			best = { value: lp.value, shares: lp.shares.map((x) => (x < minTeamShare - eps ? 0 : x)) };
			continue;
		}
		const up = [...lower];
		up[split] = minTeamShare;
		const off = [...upper];
		off[split] = 0;
		// Depth first, trying the branch nearer the LP's own share first.
		const branches = [
			{ lower: up, upper },
			{ lower, upper: off },
		];
		if (lp.shares[split] >= minTeamShare / 2) branches.reverse();
		stack.push(...branches);
	}
	// Only if the search was cut short with no solution: drop the small shares and solve again.
	if (!best) {
		const lp = solveShares(fixed, pool, free, dishPerDay, ings, bonusNeed);
		if (!lp) return null;
		const upper = lp.shares.map((x) => (x < minTeamShare - eps ? 0 : 1));
		const lower = upper.map((u) => u * minTeamShare);
		const again = solveShares(fixed, pool, free, dishPerDay, ings, bonusNeed, lower, upper);
		return again ? again.shares : null;
	}
	return best.shares;
}

/**
 * LP: shares x (`lower`–`upper`, default 0–1) of `pool` members within `free` slots, maximizing
 * Σ x·(berry + skill) + dishPerDay·c, where c ≤ 1 and c·demand_j ≤ fixed supply_j + Σ x·yield_j for every
 * recipe ingredient, and the pool's Helping Bonus members fill at least `bonusNeed` slots. Null if the
 * constraints can't all be met.
 */
function solveShares(
	fixed: TeamEntry[],
	pool: EnergyMember[],
	free: number,
	dishPerDay: number,
	ings: [IngredientName, number][],
	bonusNeed = 0,
	lower: number[] = pool.map(() => 0),
	upper: number[] = pool.map(() => 1),
): { value: number; shares: number[] } | null {
	const n = pool.length;
	const needsBonus = bonusNeed > eps;
	const bounded = lower.some((l) => l > eps);
	if (bounded && lower.reduce((a, l) => a + l, 0) > free + eps) return null;
	// Variables: x_0..x_{n-1}, c.
	const c = [...pool.map((m) => m.berry + m.skill), dishPerDay];
	if (!needsBonus && (n === 0 || free <= eps)) {
		// No one to add: the dish is cooked as far as the fixed members' ingredients go.
		let cover = 1;
		for (const [ing, need] of ings) {
			cover = Math.min(cover, fixed.reduce((a, e) => a + e.share * (e.member.yield[ing] ?? 0), 0) / (need * mealsPerDay));
		}
		return { value: dishPerDay * cover, shares: pool.map(() => 0) };
	}
	const A: number[][] = [];
	const b: number[] = [];
	for (const [ing, need] of ings) {
		A.push([...pool.map((m) => -(m.yield[ing] ?? 0)), need * mealsPerDay]);
		b.push(fixed.reduce((a, e) => a + e.share * (e.member.yield[ing] ?? 0), 0));
	}
	A.push([...pool.map(() => 0), 1]);
	b.push(1);
	A.push([...pool.map(() => 1), 0]);
	b.push(free);
	const unit = (i: number, v: number) => [...pool.map((__, j) => (j === i ? v : 0)), 0];
	pool.forEach((_, i) => {
		A.push(unit(i, 1));
		b.push(upper[i]);
		if (lower[i] > eps) {
			A.push(unit(i, -1));
			b.push(-lower[i]);
		}
	});
	if (needsBonus) {
		A.push([...pool.map((m) => (m.helpingBonus ? -1 : 0)), 0]);
		b.push(-bonusNeed);
	}
	const result = needsBonus || bounded ? simplexMaxGeneral(c, A, b, n + 1) : simplexMax(c, A, b, n + 1);
	if (!result) return null;
	return { value: result.value, shares: result.solution.slice(0, n).map((x) => Math.min(1, Math.max(0, x))) };
}

export interface SwapOption {
	policy: SwapPolicyResult;
	energy: TeamEnergy;
}

export interface SwapAnalysis {
	/** Best threshold rule. */
	best: SwapOption;
	/** Every threshold tried, lowest first (the first is "never", the last "always"). */
	options: SwapOption[];
}

/**
 * `swapIn` (an Extra Tasty Pokémon) and `partner` share one slot of size `slotSize` (0–1) next to
 * `others`, swapped after each meal by a bonus threshold (see swapPolicy). Time on the team scales
 * each one's berries, skill, ingredients and skill triggers; ingredients are stockpiled, so coverage
 * uses the time-averaged supply.
 */
export function swapAnalysis(
	others: TeamEntry[],
	swapIn: EnergyMember,
	partner: EnergyMember,
	problem: EnergyProblem,
	slotSize = 1,
): SwapAnalysis | undefined {
	if (!swapIn.tasty || slotSize <= eps) return undefined;
	const fixedSources = others.flatMap(({ member, share }) => (member.tasty ? [scaled(member.tasty, share)] : []));
	const inSource = scaled(swapIn.tasty, slotSize);
	const partnerSource = partner.tasty ? scaled(partner.tasty, slotSize) : undefined;
	const all = [...fixedSources, inSource, ...(partnerSource ? [partnerSource] : [])];
	const ings = Object.entries(problem.recipe.ingredients) as [IngredientName, number][];
	const options = candidateThresholds(all).map((threshold) => {
		const policy = swapPolicy(fixedSources, inSource, partnerSource, threshold);
		const s = policy.share;
		const mix = (f: (m: EnergyMember) => number) =>
			others.reduce((a, { member, share }) => a + share * f(member), 0) +
			slotSize * (s * f(swapIn) + (1 - s) * f(partner));
		let coverage = 1;
		for (const [ing, n] of ings) coverage = Math.min(coverage, mix((m) => m.yield[ing] ?? 0) / (n * mealsPerDay));
		const berry = mix((m) => m.berry);
		const skill = mix((m) => m.skill);
		const dish = mealsPerDay * coverage * problem.dishStrength * policy.weekMultiplier;
		return { policy, energy: { berry, skill, coverage, tastyMultiplier: policy.weekMultiplier, dish, total: berry + skill + dish } };
	});
	const best = options.reduce((a, b) => (b.energy.total > a.energy.total + 1e-9 ? b : a));
	return { best, options };
}
