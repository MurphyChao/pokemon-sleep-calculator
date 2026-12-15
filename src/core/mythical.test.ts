import { type BoxEntry, mythIngredientChoices, mythIngredientsOf, toPokemonIv, versatileSkillOf } from "./box";
import { rankEntryJob } from "./rank";
import { rateEntry } from "./rating";
import { dailyIngredientYield, dailyIngredientYieldDetail } from "./yield";
import { entryResultKey } from "../ui/storedResults";
import PokemonStrength, { createStrengthParameter } from "../vendor/pokesleep-tool/util/PokemonStrength";

const mew = (extra: Partial<BoxEntry> = {}): BoxEntry => ({
	id: "mew",
	pokemonName: "Mew",
	level: 60,
	ingredient: "AAA",
	nature: "Serious",
	subSkills: {},
	...extra,
});

describe("mythical Pokémon's own ingredients", () => {
	test("each slot offers what can be there: Slowpoke Tail only at Lv60; Darkrai any of its 8; others none", () => {
		const [lv1, lv30, lv60] = mythIngredientChoices("Mew");
		expect(lv1.map((c) => c.name)).not.toContain("tail");
		expect(lv30.map((c) => c.name)).not.toContain("tail");
		expect(lv60).toContainEqual({ name: "tail", count: 2 });
		expect(lv60).toContainEqual({ name: "soy", count: 7 });
		expect(mythIngredientChoices("Darkrai").map((s) => s.length)).toEqual([8, 8, 8]);
		expect(mythIngredientChoices("Pikachu")).toEqual([]);
	});

	test("a missing or impossible pick falls back to the species' usual one, else the slot's first choice", () => {
		const first = mythIngredientChoices("Mew").map((s) => s[0].name);
		expect(mythIngredientsOf(mew())).toEqual(["egg", "herb", first[2]]);
		expect(mythIngredientsOf(mew({ mythIngredients: ["tail", "soy", "tail"] }))).toEqual(["egg", "soy", "tail"]);
		// A reached slot always has one, even if saved as not chosen.
		expect(mythIngredientsOf(mew({ mythIngredients: [null, null, null] }))).toEqual(["egg", "herb", first[2]]);
		expect(mythIngredientsOf({ pokemonName: "Darkrai", level: 60 })).toEqual([
			"sausage",
			...mythIngredientChoices("Darkrai").slice(1).map((s) => s[0].name),
		]);
	});

	test("slots not reached yet stay empty unless chosen, also when the solvers scale the level past them", () => {
		expect(mythIngredientsOf(mew({ level: 35 }))).toEqual(["egg", "herb", null]);
		expect(mythIngredientsOf({ pokemonName: "Darkrai", level: 27 })).toEqual(["sausage", null, null]);
		// Mew's Lv30 slot always has an ingredient, also before Lv30 (as in the game); Darkrai's doesn't.
		expect(mythIngredientsOf(mew({ level: 25 }))).toEqual(["egg", "herb", null]);
		expect(mythIngredientsOf(mew({ level: 25, mythIngredients: ["egg", null, null] }))).toEqual(["egg", "herb", null]);
		expect(mythIngredientsOf(mew({ level: 25, mythIngredients: ["egg", "soy", null] }))).toEqual(["egg", "soy", null]);
		expect(mythIngredientsOf(mew({ level: 35, mythIngredients: ["egg", "herb", "soy"] }))).toEqual(["egg", "herb", "soy"]);
		const scaled = mew({ level: 60, scaledFrom: 35, mythIngredients: ["egg", "soy", null] });
		expect(mythIngredientsOf(scaled)).toEqual(["egg", "soy", null]);
		// Scaled to Lv60, the empty Lv60 slot gathers nothing: egg and soy only.
		expect(Object.keys(dailyIngredientYield(scaled)).sort()).toEqual(["egg", "soy"]);
		expect(Object.keys(dailyIngredientYield({ ...scaled, mythIngredients: ["egg", "soy", "tail"] })).sort()).toEqual([
			"egg",
			"soy",
			"tail",
		]);
	});

	test("Mew gathers the ingredients picked, in each slot's amounts", () => {
		const iv = toPokemonIv(mew({ mythIngredients: ["soy", "soy", "tail"] }));
		expect([iv.ingredient1, iv.ingredient2, iv.ingredient3].map((s) => [s.name, s.count])).toEqual([
			["soy", 2],
			["soy", 5],
			["tail", 2],
		]);
		expect(Object.keys(dailyIngredientYield(mew({ mythIngredients: ["soy", "soy", "tail"] }))).sort()).toEqual(["soy", "tail"]);
		// Below Lv60 the third pick is still locked.
		expect(Object.keys(dailyIngredientYield(mew({ level: 59, mythIngredients: ["soy", "soy", "tail"] })))).toEqual(["soy"]);
	});
});

describe("Mew's learned skill", () => {
	test("is Metronome unless one of Versatile's skills is chosen", () => {
		expect(versatileSkillOf(mew())).toBe("Metronome");
		expect(versatileSkillOf(mew({ versatileSkill: "Tasty Chance S" }))).toBe("Tasty Chance S");
		expect(versatileSkillOf(mew({ versatileSkill: "Charge Strength M (Bad Dreams)" }))).toBe("Metronome");
		expect(toPokemonIv(mew({ versatileSkill: "Ingredient Magnet S" })).versatileSkill).toBe("Ingredient Magnet S");
	});

	test("each skill triggers at its own rate: 6.40% for Charge Strength S, 2.84% for Berry Burst", () => {
		const rate = (versatileSkill: BoxEntry["versatileSkill"]) =>
			new PokemonStrength(toPokemonIv(mew({ versatileSkill })), createStrengthParameter({})).pokemonIv.skillRate;
		expect(rate("Charge Strength S (Random)")).toBeCloseTo(0.064, 6);
		expect(rate("Charge Energy S")).toBeCloseTo(0.064, 6);
		expect(rate("Energizing Cheer S")).toBeCloseTo(0.0439, 6);
		expect(rate("Tasty Chance S")).toBeCloseTo(0.04, 6);
		expect(rate("Energy for Everyone S")).toBeCloseTo(0.0337, 6);
		expect(rate("Berry Burst")).toBeCloseTo(0.0284, 6);
		// Not quite in proportion per day: only so many skills are kept while asleep.
		const options = { inventoryLimit: false, campTicket: false, energy: "full" as const, sleepScore: 100 };
		const perDay = (versatileSkill: BoxEntry["versatileSkill"]) =>
			dailyIngredientYieldDetail(mew({ versatileSkill }), options).skillsPerDay;
		expect(perDay("Charge Strength S (Random)")).toBeGreaterThan(perDay("Tasty Chance S") * 1.3);
		expect(perDay("Tasty Chance S")).toBeGreaterThan(perDay("Berry Burst") * 1.15);
	});

	test("an ingredient skill counts as ingredients, Tasty Chance as Extra Tasty", () => {
		expect(Object.keys(dailyIngredientYieldDetail(mew({ versatileSkill: "Ingredient Magnet S" })).skill).length).toBeGreaterThan(0);
		expect(dailyIngredientYieldDetail(mew({ versatileSkill: "Tasty Chance S" })).tasty).toBeDefined();
	});
});

describe("Rarity, Rank and saved results", () => {
	test("mythical Pokémon aren't rated or ranked, but still have a role", () => {
		expect(() => rateEntry(mew())).toThrow(/aren't rated/);
		const job = rankEntryJob(mew({ versatileSkill: "Ingredient Magnet S" }));
		expect(job.categories).toEqual([]);
		expect(job.role).toBe("ingredients");
		expect(rankEntryJob({ ...mew(), pokemonName: "Darkrai" }).categories).toEqual([]);
	});

	test("results are kept apart by Mew's picks and learned skill, and other Pokémon's keys are unchanged", () => {
		const key = (e: BoxEntry) => JSON.stringify(entryResultKey(e));
		expect(key(mew({ mythIngredients: ["soy", "soy", "tail"] }))).not.toBe(key(mew({ mythIngredients: ["soy", "soy", "soy"] })));
		expect(key(mew({ versatileSkill: "Berry Burst" }))).not.toBe(key(mew({ versatileSkill: "Tasty Chance S" })));
		const pikachu: BoxEntry = { ...mew(), pokemonName: "Pikachu" };
		expect(entryResultKey(pikachu)).toHaveLength(8);
	});
});
