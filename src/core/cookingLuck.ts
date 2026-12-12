/**
 * How lucky a week of cooking was: Extra Tasty dishes and the energy they added, against what each meal's
 * chance would give on average. Feeds the cooking log's chart and comments.
 */
import { type CookingLog, type CookingRecord, isCooked, type Meal, meals, slotKey, tastyChance, tastyMultiplier, weekDays } from "./cooking";

/** One meal slot of the week, in order (Monday breakfast first), with the running totals up to and including it. */
export interface LuckPoint {
	day: string;
	meal: Meal;
	/** The logged dish, if it was cooked. */
	record?: CookingRecord;
	/** Its Extra Tasty chance (0–1), 0 if not cooked. */
	chance: number;
	/** Extra Tasty dishes so far, and the expected number for the meals so far. */
	tasty: number;
	expectedTasty: number;
	/** Variance of the Extra Tasty count so far (each meal a coin with its own chance). */
	varianceTasty: number;
	/** Energy Extra Tasty added so far (above the plain dishes), and the expected amount for the meals so far. */
	bonus: number;
	expectedBonus: number;
	/** Variance of that added energy so far. */
	varianceBonus: number;
}

/**
 * The energy a dish would have had without Extra Tasty: the logged energy, divided by the day's multiplier if
 * it was Extra Tasty. Undefined without the energy.
 */
export function plainEnergy(r: CookingRecord): number | undefined {
	if (r.energy === undefined) return undefined;
	return r.extraTasty ? r.energy / tastyMultiplier(r.day) : r.energy;
}

/** Every meal slot of the week starting on `monday` (21), with running totals. */
export function weekLuck(log: CookingLog, monday: string): LuckPoint[] {
	const points: LuckPoint[] = [];
	let tasty = 0;
	let expectedTasty = 0;
	let varianceTasty = 0;
	let bonus = 0;
	let expectedBonus = 0;
	let varianceBonus = 0;
	for (const day of weekDays(monday)) {
		for (const meal of meals) {
			const r = log[slotKey(day, meal)];
			const cooked = r && isCooked(r);
			const p = cooked ? tastyChance(r) / 100 : 0;
			if (cooked) {
				if (r.extraTasty) tasty++;
				expectedTasty += p;
				varianceTasty += p * (1 - p);
				const plain = plainEnergy(r);
				if (plain !== undefined) {
					const extra = plain * (tastyMultiplier(day) - 1);
					if (r.extraTasty) bonus += extra;
					expectedBonus += p * extra;
					varianceBonus += p * (1 - p) * extra * extra;
				}
			}
			points.push({
				day,
				meal,
				...(cooked && { record: r }),
				chance: p,
				tasty,
				expectedTasty,
				varianceTasty,
				bonus,
				expectedBonus,
				varianceBonus,
			});
		}
	}
	return points;
}

/** Chances of 0, 1, … n successes from independent tries with these chances (Poisson binomial). */
export function successDistribution(chances: number[]): number[] {
	let dist = [1];
	for (const p of chances) {
		const next = new Array(dist.length + 1).fill(0);
		dist.forEach((q, k) => {
			next[k] += q * (1 - p);
			next[k + 1] += q * p;
		});
		dist = next;
	}
	return dist;
}

/**
 * Where `count` successes sit among all outcomes of these chances, 0–1: the share of weeks that do worse, plus
 * half of those that do the same (so an outcome as likely to be beaten as not is 0.5).
 */
export function luckPercentile(chances: number[], count: number): number {
	const dist = successDistribution(chances);
	let below = 0;
	for (let k = 0; k < Math.min(count, dist.length); k++) below += dist[k];
	return below + (dist[count] ?? 0) / 2;
}

/** The longest run of cooked meals in a row without Extra Tasty (uncooked meals are skipped), and whether it's still going. */
export function longestDrySpell(points: LuckPoint[]): { length: number; ongoing: boolean } {
	let best = 0;
	let run = 0;
	for (const p of points) {
		if (!p.record) continue;
		run = p.record.extraTasty ? 0 : run + 1;
		best = Math.max(best, run);
	}
	return { length: best, ongoing: run > 0 && run === best };
}
