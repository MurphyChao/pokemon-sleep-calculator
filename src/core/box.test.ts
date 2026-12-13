import { type BoxEntry, canMint, effectiveNature, evolutionChoices, evolveToFinal, formSpeeds, forRating, isMinted, keepFormHelpsFaster, maxMainSkill, maxSubSkillSeeds, nextSubSkill, scaleLevels, toPokemonIv } from "./box";
import { rateEntry } from "./rating";

const e = (pokemonName: string, extra: Partial<BoxEntry> = {}): BoxEntry => ({
	id: pokemonName,
	pokemonName,
	level: 30,
	ingredient: "AAA",
	nature: "Serious",
	subSkills: {},
	...extra,
});

describe("evolveToFinal", () => {
	it("evolves to the final form, raising the skill level once per evolution", () => {
		const [venusaur] = evolveToFinal([e("Bulbasaur", { skillLevel: 2 })], true);
		expect(venusaur).toMatchObject({ pokemonName: "Venusaur", skillLevel: 4, evolvedFrom: "Bulbasaur" });
		expect(evolveToFinal([e("Ivysaur", { skillLevel: 2 })], true)[0]).toMatchObject({ pokemonName: "Venusaur", skillLevel: 3 });
	});

	it("leaves final forms, Pokémon that don't evolve and the box itself alone", () => {
		const box = [e("Venusaur"), e("Darkrai")];
		expect(evolveToFinal(box, true)).toEqual(box);
		const unevolved = [e("Bulbasaur")];
		expect(evolveToFinal(unevolved, false)).toBe(unevolved);
	});

	it("caps the skill level at the evolved skill's maximum", () => {
		const [evolved] = evolveToFinal([e("Bulbasaur", { skillLevel: 99 })], true);
		expect(evolved.skillLevel).toBeLessThan(99);
	});

	it("evolves Toxel by nature, and branching lines into the chosen form or the default", () => {
		expect(evolveToFinal([e("Toxel", { nature: "Hardy" })], true)[0].pokemonName).toBe("Toxtricity (Amped)");
		expect(evolveToFinal([e("Toxel", { nature: "Calm" })], true)[0].pokemonName).toBe("Toxtricity (Low Key)");
		expect(evolutionChoices(e("Toxel", { nature: "Calm" }))).toEqual([]);
		// Defaults: Ralts and Kirlia → Gardevoir, Slowpoke → Slowking, Eevee → Espeon.
		const names = (box: BoxEntry[]) => evolveToFinal(box, true).map((x) => x.pokemonName);
		expect(names([e("Ralts"), e("Kirlia"), e("Slowpoke"), e("Eevee")])).toEqual(["Gardevoir", "Gardevoir", "Slowking", "Espeon"]);
		// The user's choice wins; one that isn't a final form of the line is ignored (the default is used).
		expect(names([e("Ralts", { evolveTo: "Gallade" }), e("Eevee", { evolveTo: "Sylveon" }), e("Slowpoke", { evolveTo: "Gallade" })])).toEqual([
			"Gallade",
			"Sylveon",
			"Slowking",
		]);
		expect(evolutionChoices(e("Ralts")).sort()).toEqual(["Gallade", "Gardevoir"]);
		expect(evolutionChoices(e("Eevee"))).toHaveLength(8);
		expect(evolutionChoices(e("Bulbasaur"))).toEqual([]);
		expect(evolutionChoices(e("Gardevoir"))).toEqual([]);
	});

	it("combines with level scaling", () => {
		const [x] = scaleLevels(evolveToFinal([e("Bulbasaur", { level: 10 })], true), 50);
		expect(x).toMatchObject({ pokemonName: "Venusaur", level: 50, scaledFrom: 10, evolvedFrom: "Bulbasaur" });
	});
});

describe("maxMainSkill", () => {
	it("sets every main skill to its maximum level, after evolving for the evolved skill's", () => {
		const [pikachu] = maxMainSkill([e("Pikachu", { skillLevel: 2 })], true);
		expect(pikachu.skillLevel).toBeGreaterThan(2);
		expect(maxMainSkill([pikachu], true)[0]).toBe(pikachu);
		const [venusaur] = maxMainSkill(evolveToFinal([e("Bulbasaur", { skillLevel: 1 })], true), true);
		expect(venusaur).toMatchObject({ pokemonName: "Venusaur", skillLevel: maxMainSkill([e("Venusaur")], true)[0].skillLevel });
	});
	it("leaves the box alone when off", () => {
		const box = [e("Pikachu", { skillLevel: 2 })];
		expect(maxMainSkill(box, false)).toBe(box);
	});
});

describe("maxSubSkillSeeds", () => {
	const seeded = (level: number, subSkills: BoxEntry["subSkills"]) =>
		maxSubSkillSeeds([e("Pikachu", { level, subSkills })], true)[0].subSkills;

	it("knows the upgrade paths", () => {
		expect(nextSubSkill("Helping Speed S")).toBe("Helping Speed M");
		expect(nextSubSkill("Inventory Up M")).toBe("Inventory Up L");
		expect(nextSubSkill("Inventory Up L")).toBeUndefined();
		expect(nextSubSkill("Berry Finding S")).toBeUndefined(); // no Berry Finding M
		expect(nextSubSkill("Skill Level Up M")).toBeUndefined();
		expect(nextSubSkill("Helping Bonus")).toBeUndefined();
	});

	it("upgrades unlocked subskills as far as they go", () => {
		expect(seeded(60, { lv10: "Helping Speed S", lv25: "Ingredient Finder S", lv50: "Inventory Up S" })).toEqual({
			lv10: "Helping Speed M",
			lv25: "Ingredient Finder M",
			lv50: "Inventory Up L",
		});
	});

	it("never upgrades into a subskill the Pokémon already has", () => {
		expect(seeded(60, { lv10: "Helping Speed S", lv25: "Helping Speed M" })).toEqual({
			lv10: "Helping Speed S",
			lv25: "Helping Speed M",
		});
		// Inventory Up M goes to L first, which frees M for the S.
		expect(seeded(60, { lv10: "Inventory Up S", lv25: "Inventory Up M" })).toEqual({
			lv10: "Inventory Up M",
			lv25: "Inventory Up L",
		});
	});

	it("only upgrades unlocked slots, but counts locked ones as already had", () => {
		// Lv30: the Lv50 slot is locked, and its Helping Speed M blocks the Lv10 upgrade.
		expect(seeded(30, { lv10: "Helping Speed S", lv25: "Skill Trigger S", lv50: "Helping Speed M" })).toEqual({
			lv10: "Helping Speed S",
			lv25: "Skill Trigger M",
			lv50: "Helping Speed M",
		});
		expect(seeded(20, { lv10: "Helping Speed S", lv25: "Skill Trigger S" })).toEqual({
			lv10: "Helping Speed M",
			lv25: "Skill Trigger S",
		});
	});

	it("records what changed, leaves unchanged entries and the box alone", () => {
		const [x] = maxSubSkillSeeds([e("Pikachu", { level: 60, subSkills: { lv10: "Inventory Up S" } })], true);
		expect(x.seededFrom).toEqual({ lv10: "Inventory Up S" });
		const gold = [e("Pikachu", { level: 60, subSkills: { lv10: "Helping Bonus" } })];
		expect(maxSubSkillSeeds(gold, true)[0]).toBe(gold[0]);
		expect(maxSubSkillSeeds(gold, false)).toBe(gold);
	});

	it("unlocks slots by the scaled level", () => {
		const box = scaleLevels([e("Pikachu", { level: 10, subSkills: { lv10: "Helping Speed S", lv50: "Skill Trigger S" } })], 50);
		expect(maxSubSkillSeeds(box, true)[0].subSkills).toEqual({ lv10: "Helping Speed M", lv50: "Skill Trigger M" });
	});
});

describe("Neutralizing Mint", () => {
	const pupitar = (nature: string, mint?: boolean) => e("Pupitar", { level: 41, nature, mint });

	it("can only be used on a nature with effects", () => {
		expect(canMint("Adamant")).toBe(true);
		expect(canMint("Serious")).toBe(false);
		expect(isMinted(pupitar("Adamant", true))).toBe(true);
		expect(isMinted(pupitar("Serious", true))).toBe(false);
		expect(effectiveNature(pupitar("Adamant", true))).toBe("Serious");
		expect(effectiveNature(pupitar("Adamant"))).toBe("Adamant");
	});

	it("removes the nature's effects from every number", () => {
		// Adamant raises help speed and lowers ingredient finding; minted, it works like a neutral nature.
		const iv = toPokemonIv(pupitar("Adamant", true));
		expect(iv.nature.name).toBe("Adamant");
		expect(iv.nature.mint).toBe(true);
		const neutral = rateEntry(pupitar("Serious"));
		expect(rateEntry(pupitar("Adamant", true))).toEqual(neutral);
		expect(rateEntry(pupitar("Adamant")).better).not.toBe(neutral.better);
	});
});

describe("Good-Night Ribbon", () => {
	it("raises the carry limit by 1, 3, 6 and 8", () => {
		const base = toPokemonIv(e("Blissey")).carryLimit;
		expect([1, 2, 3, 4].map((r) => toPokemonIv(e("Blissey", { ribbon: r as 1 })).carryLimit - base)).toEqual([1, 3, 6, 8]);
	});

	it("speeds up only a Pokémon that can still evolve, from 500 h", () => {
		const speed = (name: string, ribbon?: 1 | 2 | 3 | 4) => toPokemonIv(e(name, { ribbon })).frequencyWithHelpingBonus(0);
		expect(speed("Chansey", 1)).toBe(speed("Chansey"));
		expect(speed("Chansey", 4) / speed("Chansey")).toBeCloseTo(0.88, 2);
		expect(speed("Pichu", 4) / speed("Pichu")).toBeCloseTo(0.75, 2);
		expect(speed("Blissey", 4)).toBe(speed("Blissey"));
	});

	it("ignores a level it doesn't know", () => {
		expect(toPokemonIv(e("Chansey", { ribbon: 7 as 1 })).ribbon).toBe(0);
	});

	it("leaves a 2,000 h Chansey faster than a Blissey", () => {
		const speeds = formSpeeds(e("Chansey", { ribbon: 4 }));
		expect(speeds?.finalName).toBe("Blissey");
		expect(speeds && speeds.current < speeds.final).toBe(true);
		expect(formSpeeds(e("Blissey"))).toBeUndefined();
	});
});

describe("kept forms", () => {
	it("aren't evolved by Final evolution", () => {
		const box = [e("Chansey", { keepForm: true, ribbon: 4 }), e("Bulbasaur")];
		expect(evolveToFinal(box, true).map((x) => x.pokemonName)).toEqual(["Chansey", "Venusaur"]);
	});

	it("are worth keeping only when the ribbon makes them help faster than the final form", () => {
		expect(keepFormHelpsFaster(e("Chansey", { ribbon: 4 }))).toBe(true);
		expect(keepFormHelpsFaster(e("Chansey", { ribbon: 2 }))).toBe(false);
		expect(keepFormHelpsFaster(e("Chansey"))).toBe(false);
		expect(keepFormHelpsFaster(e("Vigoroth", { ribbon: 2 }))).toBe(true);
		expect(keepFormHelpsFaster(e("Bulbasaur", { ribbon: 4 }))).toBe(false);
		expect(keepFormHelpsFaster(e("Blissey", { ribbon: 4 }))).toBe(false);
	});

	it("are judged by Rarity and Rank as the final form, without the ribbon", () => {
		const [rated] = forRating([e("Chansey", { keepForm: true, ribbon: 4 })]);
		expect(rated.pokemonName).toBe("Blissey");
		expect(rated.ribbon).toBeUndefined();
		expect(rated.keepForm).toBeUndefined();
		const plain = [e("Bulbasaur")];
		expect(forRating(plain)[0]).toEqual(evolveToFinal(plain, true)[0]);
	});
});

