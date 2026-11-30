import { describe, expect, it } from "vitest";
import tables60 from "../data/rank-tables-60.json";
import tables80 from "../data/rank-tables-80.json";
import type { BoxEntry } from "./box";
import { type RankTables, rankEntry, rankOptions } from "./rank";
import { bestAcrossLevels, rateEntry, ratingChoiceOf, ratingLevelOf, subSkillSlotsAt } from "./rating";
import { defaultYieldOptions } from "./yield";

describe("Best: the best result across levels", () => {
	const r = (level: number, better: number) => ({ level, better, grade: better < 0.03 ? ("S" as const) : ("A" as const) });

	it("picks the fewest rolls better, the lower level on a tie, and lists every level", () => {
		expect(bestAcrossLevels([r(60, 0.05), r(70, 0.021), r(80, 0.014)])).toEqual({
			...r(80, 0.014),
			allLevels: [
				{ level: 60, grade: "A", better: 0.05 },
				{ level: 70, grade: "S", better: 0.021 },
				{ level: 80, grade: "S", better: 0.014 },
			],
		});
		expect(bestAcrossLevels([r(60, 0.02), r(70, 0.02), r(80, 0.05)])?.level).toBe(60);
	});

	it("waits for every level, and is null only if no level could be rated", () => {
		expect(bestAcrossLevels([r(60, 0.05), undefined, r(80, 0.01)])).toBeUndefined();
		expect(bestAcrossLevels([null, null, null])).toBeNull();
		expect(bestAcrossLevels([null, r(70, 0.1), null])?.level).toBe(70);
	});

	it("is a choice of the setting, while the core always gets a level", () => {
		expect(ratingChoiceOf({ ratingLevel: "best" })).toBe("best");
		expect(ratingChoiceOf({})).toBe(60);
		expect(ratingLevelOf({ ratingLevel: "best" })).toBe(60);
	});
});

const at = (ratingLevel: 60 | 70 | 80) => ({ ...defaultYieldOptions, ratingLevel });

/** Great subskills in the first three slots, useless ones in the Lv70 and Lv80 slots. */
const sceptile = (lv70: string, lv80: string): BoxEntry => ({
	id: "s",
	pokemonName: "Sceptile",
	level: 30,
	ingredient: "AAA",
	nature: "Adamant",
	subSkills: {
		lv10: "Berry Finding S",
		lv25: "Helping Speed M",
		lv50: "Helping Speed S",
		lv70: lv70 as never,
		lv80: lv80 as never,
	},
});

describe("judging at a level", () => {
	it("defaults to Lv60, with 3 subskills unlocked there, 4 at Lv70 and 5 at Lv80", () => {
		expect(ratingLevelOf({})).toBe(60);
		expect(ratingLevelOf(defaultYieldOptions)).toBe(60);
		expect(ratingLevelOf({ ratingLevel: 80 })).toBe(80);
		expect([60, 70, 80].map(subSkillSlotsAt)).toEqual([3, 4, 5]);
	});

	it("judges a Pokémon with strong early subskills and weak late ones better at Lv60 than at Lv80", () => {
		const e = sceptile("Sleep EXP Bonus", "Research EXP Bonus");
		const r60 = rateEntry(e, at(60));
		const r80 = rateEntry(e, at(80));
		expect(r60.better).toBeLessThan(r80.better);
		expect(r60.grade).toBe("S");
		expect(r80.grade).not.toBe("S");
		// The same goes for Rank, against the shipped tables of each level.
		const k60 = rankEntry(e, tables60 as RankTables, { ...rankOptions, ratingLevel: 60 });
		const k80 = rankEntry(e, tables80 as RankTables, { ...rankOptions, ratingLevel: 80 });
		expect(k60?.better).toBeLessThan(k80?.better ?? 0);
		// Its current level (30) doesn't matter: it's judged at its potential at the chosen level.
		expect(rateEntry({ ...e, level: 75 }, at(60))).toEqual(r60);
	});

	it("ignores subskills (and Helping Bonus) in slots not unlocked at the level judged at", () => {
		const junk = sceptile("Sleep EXP Bonus", "Research EXP Bonus");
		const bonus = sceptile("Helping Bonus", "Research EXP Bonus");
		expect(rateEntry(bonus, at(60))).toEqual(rateEntry(junk, at(60)));
		expect(rateEntry(bonus, at(70)).better).toBeLessThan(rateEntry(junk, at(70)).better);
		// The best build found has only as many subskills as are unlocked.
		expect(rateEntry(junk, at(60)).best.subSkills.length).toBeLessThanOrEqual(3);
		expect(rateEntry(junk, at(80)).best.subSkills).toHaveLength(5);
	});
});
