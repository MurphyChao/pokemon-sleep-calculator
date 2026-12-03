import { describe, expect, it } from "vitest";
import tables60 from "../data/rank-tables-60.json";
import tables80 from "../data/rank-tables-80.json";
import type { SubSkillType } from "../vendor/pokesleep-tool/util/SubSkill";
import type { BoxEntry } from "./box";
import { categoryIngredient, hybridCategory, type RankTables, rankEntry, rankOptions, standardAt } from "./rank";
import { rateEntry } from "./rating";

const e = (name: string, nature: string, subs: SubSkillType[], ingredient: BoxEntry["ingredient"] = "AAA"): BoxEntry => ({
	id: name,
	pokemonName: name,
	level: 60,
	ingredient,
	nature,
	subSkills: Object.fromEntries(subs.map((s, i) => [["lv10", "lv25", "lv50", "lv70", "lv80"][i], s])),
});
const rolls: [string, SubSkillType[]][] = [
	["Serious", []],
	["Modest", ["Skill Trigger M", "Helping Speed M", "Skill Trigger S"]],
	["Quiet", ["Ingredient Finder M", "Helping Speed M", "Ingredient Finder S"]],
	["Serious", ["Helping Speed M", "Ingredient Finder M", "Skill Trigger M"]],
];

describe("hybrids (ingredients + a support skill)", () => {
	it("are ranked against their own species, so their Rank is their Rarity", () => {
		for (const name of ["Drampa", "Blissey", "Cramorant", "Comfey"]) {
			for (const [nature, subs] of rolls) {
				const x = e(name, nature, subs);
				const rank = rankEntry(x, tables60 as RankTables, rankOptions);
				expect(rank?.category).toMatch(new RegExp(`^hybrid:\\w+:${name}$`));
				expect(rank?.best).toBe(name);
				expect(rank?.better).toBeCloseTo(rateEntry(x, rankOptions).better, 9);
			}
		}
		// A plain Drampa used to rank S against Tyranitar's soy rolls; now it's its Rarity, B.
		expect(rankEntry(e("Drampa", "Serious", []), tables60 as RankTables, rankOptions)?.grade).toBe("B");
	});

	it("show their two jobs as shares of standard specialists at the level judged at, in slots", () => {
		expect(standardAt("ingredients", 60)).toEqual(["Helping Speed M", "Ingredient Finder M"]);
		expect(standardAt("skill", 70)).toEqual(["Helping Speed M", "Skill Trigger M", "Skill Trigger S"]);
		expect(standardAt("ingredients", 80)).toHaveLength(4);
		// The best avocado Drampa (ABB, Mild, Ingredient Finder M, Helping Speed M, Ingredient Finder S).
		const best = e("Drampa", "Mild", ["Ingredient Finder M", "Helping Speed M", "Ingredient Finder S"], "ABB");
		const slots = rankEntry(best, tables60 as RankTables, rankOptions)?.slots;
		expect(slots?.ingredient).toBe("avocado");
		// The standards are the rank's references: Crustle gathers the most avocados at Lv60 (its skill included).
		expect(slots?.ingredientBest).toBe("Crustle");
		expect(slots?.skillBest).toBe("Dedenne");
		expect(slots?.ingredientShare).toBeCloseTo(1.01, 2);
		expect(slots?.skillShare).toBeCloseTo(0.41, 2);
		expect(slots?.total).toBeCloseTo(1.42, 2);
		// It's the best avocado Drampa there is; a plain one does 0.84.
		expect(slots?.best).toBeCloseTo(slots?.total ?? 0, 6);
		expect(slots?.plain).toBeCloseTo(0.84, 2);
		// At Lv80 the standards have four subskills, so the best stays about the same.
		const lv80 = rankEntry({ ...best, subSkills: { ...best.subSkills, lv70: "Skill Trigger M", lv80: "Helping Speed S" } }, tables80 as RankTables, {
			...rankOptions,
			ratingLevel: 80,
		})?.slots;
		expect(Math.abs((lv80?.best ?? 0) - (slots?.best ?? 0))).toBeLessThan(0.15);
	});

	it("leave the specialists alone: a gatherer still ranks against the best gatherer, not against hybrids", () => {
		expect(rankEntry(e("Tyranitar", "Serious", []), tables60 as RankTables, rankOptions)?.category).toBe("ingredient:ginger");
		expect(categoryIngredient(hybridCategory("soy", "Drampa"))).toBe("soy");
		expect(categoryIngredient("ingredient:milk")).toBe("milk");
		expect(categoryIngredient("skill:Tasty Chance S")).toBeUndefined();
	});
});
