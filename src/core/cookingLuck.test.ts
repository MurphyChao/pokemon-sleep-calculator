import { type CookingLog, type CookingRecord, slotKey } from "./cooking";
import { longestDrySpell, luckPercentile, plainEnergy, successDistribution, weekLuck } from "./cookingLuck";

// 2026-11-30 is a Monday; 2026-12-06 the Sunday.
const monday = "2026-11-30";
const logOf = (records: CookingRecord[]): CookingLog => Object.fromEntries(records.map((r) => [slotKey(r.day, r.meal), r]));

describe("weekLuck", () => {
	it("runs through the week's 21 meals, counting Extra Tasty and the energy it added against each meal's chance", () => {
		const log = logOf([
			{ day: "2026-11-30", meal: 0, recipeId: "x", energy: 10000, extraTasty: false, tastyBonus: 30 }, // 40%
			{ day: "2026-11-30", meal: 1, recipeId: "x", energy: 20000, extraTasty: true, tastyBonus: 0 }, // 10%, plain 10000
			{ day: "2026-12-06", meal: 2, recipeId: "x", energy: 30000, extraTasty: true, tastyBonus: 90 }, // Sunday: 100%, ×3, plain 10000
		]);
		const points = weekLuck(log, monday);
		expect(points).toHaveLength(21);
		expect(points[0]).toMatchObject({ chance: 0.4, tasty: 0, expectedTasty: 0.4, bonus: 0, expectedBonus: 4000 });
		expect(points[1].tasty).toBe(1);
		expect(points[1].expectedTasty).toBeCloseTo(0.5, 12);
		expect(points[1].bonus).toBe(10000);
		expect(points[1].expectedBonus).toBeCloseTo(5000, 9);
		// Uncooked meals change nothing.
		expect(points[2]).toMatchObject({ chance: 0, tasty: 1, bonus: 10000 });
		expect(points[2].record).toBeUndefined();
		const end = points[20];
		expect(end.tasty).toBe(2);
		expect(end.expectedTasty).toBeCloseTo(1.5, 12);
		expect(end.bonus).toBe(30000);
		expect(end.expectedBonus).toBeCloseTo(25000, 9);
		// A sure thing adds no spread.
		expect(end.varianceTasty).toBeCloseTo(0.4 * 0.6 + 0.1 * 0.9, 12);
	});

	it("takes the plain dish's energy from an Extra Tasty one by the day's multiplier", () => {
		expect(plainEnergy({ day: "2026-11-30", meal: 0, energy: 20000, extraTasty: true })).toBe(10000);
		expect(plainEnergy({ day: "2026-12-06", meal: 0, energy: 30000, extraTasty: true })).toBe(10000);
		expect(plainEnergy({ day: "2026-12-06", meal: 0, energy: 30000 })).toBe(30000);
		expect(plainEnergy({ day: "2026-12-06", meal: 0, recipeId: "x" })).toBeUndefined();
	});
});

describe("luck", () => {
	it("gives the chances of each number of Extra Tasty dishes", () => {
		const dist = successDistribution([0.5, 0.5]);
		expect(dist).toEqual([0.25, 0.5, 0.25]);
		expect(successDistribution([0.1, 0.2, 0.3]).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
	});

	it("places a count among all outcomes: worse weeks, plus half the equal ones", () => {
		expect(luckPercentile([0.5, 0.5], 1)).toBeCloseTo(0.5, 12);
		expect(luckPercentile([0.5, 0.5], 2)).toBeCloseTo(0.875, 12);
		expect(luckPercentile([0.5, 0.5], 0)).toBeCloseTo(0.125, 12);
		// 0 from ten 10% meals: 35% of weeks get none, none do worse.
		expect(luckPercentile(new Array(10).fill(0.1), 0)).toBeCloseTo(0.9 ** 10 / 2, 12);
	});

	it("finds the longest run of cooked meals without Extra Tasty, skipping meals not logged", () => {
		const cooked = (day: string, meal: 0 | 1 | 2, extraTasty: boolean): CookingRecord => ({ day, meal, recipeId: "x", energy: 1, extraTasty });
		const log = logOf([
			cooked("2026-11-30", 0, false),
			cooked("2026-11-30", 1, false),
			cooked("2026-12-01", 0, false), // 2026-11-30 dinner not logged: still the same run
			cooked("2026-12-01", 1, true),
			cooked("2026-12-01", 2, false),
		]);
		expect(longestDrySpell(weekLuck(log, monday))).toEqual({ length: 3, ongoing: false });
		const dryEnd = logOf([cooked("2026-11-30", 0, true), cooked("2026-11-30", 1, false), cooked("2026-11-30", 2, false)]);
		expect(longestDrySpell(weekLuck(dryEnd, monday))).toEqual({ length: 2, ongoing: true });
	});
});
