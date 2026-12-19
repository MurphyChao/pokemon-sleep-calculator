import type { BoxEntry } from "./box";
import { BoxFileError, planImport, readIqdoohExport, samePokemon } from "./boxImport";

/** An iqdooh.top export entry with the fields the importer reads. */
const raw = (fields: Record<string, unknown>) => ({
	id: "x",
	addedAt: 0,
	flagged: false,
	shiny: false,
	satiety: 0,
	level: 60,
	levelReal: 60,
	selected: ["speedS", "ingS", "invS", "skillS", "expSleep"],
	incAttr: null,
	decAttr: null,
	ingChoice2: "a",
	ingChoice3: "a",
	...fields,
});
const file = (...entries: Record<string, unknown>[]) => JSON.stringify({ version: 1, exportedAt: 0, entries });

test("reads species by dex number, level, nature, subskills in unlock order, and the A/B/C picks", () => {
	const { pokemon, unknown } = readIqdoohExport(
		file(
			raw({
				dex: "#006",
				name: "喷火龙",
				nickname: "喷火龙",
				level: 70,
				levelReal: 70,
				selected: ["fruitS", "speedM", "skillM", "invS", "lvS"],
				incAttr: "H",
				decAttr: "E",
				ingChoice2: "b",
				ingChoice3: "c",
			}),
		),
	);
	expect(unknown).toEqual([]);
	expect(pokemon).toEqual([
		{
			entry: {
				id: "",
				pokemonName: "Charizard",
				level: 70,
				ingredient: "ABC",
				// Helping speed up, EXP down.
				nature: "Brave",
				subSkills: {
					lv10: "Berry Finding S",
					lv25: "Helping Speed M",
					lv50: "Skill Trigger M",
					lv70: "Inventory Up S",
					lv80: "Skill Level Up S",
				},
			},
		},
	]);
});

test("each nature code pair is the game's nature; no codes is a neutral one", () => {
	const nature = (incAttr: string | null, decAttr: string | null) =>
		readIqdoohExport(file(raw({ dex: "#006", incAttr, decAttr }))).pokemon[0].entry.nature;
	expect(nature("S", "V")).toBe("Gentle");
	expect(nature("F", "E")).toBe("Quiet");
	expect(nature("V", "H")).toBe("Bold");
	expect(nature("E", "S")).toBe("Naive");
	expect(nature(null, null)).toBe("Serious");
});

test("the real level, a renamed (or since evolved) Pokémon's name, and a branching line's plan", () => {
	const [shuckle, torterra, eevee] = readIqdoohExport(
		file(
			raw({ dex: "#213", name: "壶壶", nickname: "壶壶", level: 50, levelReal: 23 }),
			raw({ dex: "#389", name: "土台龟", nickname: "草苗龟" }),
			raw({ dex: "#133", name: "伊布", nickname: "伊布", pvpBranchPick: "#197" }),
		),
	).pokemon.map((p) => p.entry);
	expect(shuckle.level).toBe(23);
	expect(shuckle.nickname).toBeUndefined();
	expect(torterra).toMatchObject({ pokemonName: "Torterra", nickname: "草苗龟" });
	expect(eevee).toMatchObject({ pokemonName: "Eevee", evolveTo: "Umbreon" });
});

test("a missing pick or a letter the Pokémon doesn't have is its first ingredient", () => {
	// Infernape, its Lv60 pick missing.
	const entry = readIqdoohExport(file(raw({ dex: "#392", ingChoice2: "b", ingChoice3: null }))).pokemon[0].entry;
	expect(entry.ingredient).toBe("ABA");
});

test("forms: a numbered one, a size in the name, the base form otherwise; unknown Pokémon are listed", () => {
	const read = readIqdoohExport(
		file(
			raw({ dex: "#194-1", name: "乌波" }),
			raw({ dex: "#194", name: "乌波" }),
			raw({ dex: "#710", name: "南瓜精(中)" }),
			raw({ dex: "#711", name: "南瓜怪人(特大)" }),
			raw({ dex: "#025-3", name: "皮卡丘" }),
			raw({ dex: "#9999", name: "未知" }),
		),
	);
	expect(read.pokemon.map((p) => [p.entry.pokemonName, !!p.formGuessed])).toEqual([
		["Wooper (Paldea)", false],
		["Wooper", false],
		["Pumpkaboo (Medium)", false],
		["Gourgeist (Jumbo)", false],
		// Pikachu has several forms: which one "-3" is can't be told for sure.
		[expect.stringMatching(/^Pikachu/), true],
	]);
	expect(read.unknown).toEqual(["未知"]);
});

test("unknown subskill codes are left empty and listed", () => {
	const [p] = readIqdoohExport(file(raw({ dex: "#006", selected: ["speedS", "newThing", null, "invS", "skillS"] }))).pokemon;
	expect(p.entry.subSkills).toEqual({ lv10: "Helping Speed S", lv70: "Inventory Up S", lv80: "Skill Trigger S" });
	expect(p.unknownSubSkills).toEqual(["newThing"]);
});

test("rejects files that aren't a box export", () => {
	expect(() => readIqdoohExport("not json")).toThrow(BoxFileError);
	expect(() => readIqdoohExport(JSON.stringify({ data: {} }))).toThrow(BoxFileError);
	expect(() => readIqdoohExport(JSON.stringify({ entries: [{ foo: 1 }] }))).toThrow(BoxFileError);
});

const entry = (fields: Partial<BoxEntry>): BoxEntry => ({
	id: "box",
	pokemonName: "Charmander",
	level: 20,
	ingredient: "AAA",
	nature: "Brave",
	subSkills: { lv10: "Helping Speed S", lv25: "Ingredient Finder S", lv50: "Inventory Up S", lv70: "Skill Trigger S", lv80: "Sleep EXP Bonus" },
	...fields,
});

test("the same Pokémon: evolved since, a subskill raised by a seed or in another slot, any neutral nature", () => {
	const mine = entry({});
	expect(samePokemon(mine, entry({ pokemonName: "Charizard", level: 60, ingredient: "ABB" }))).toBe(true);
	expect(samePokemon(mine, entry({ subSkills: { ...mine.subSkills, lv10: "Helping Speed M" } }))).toBe(true);
	expect(
		samePokemon(mine, entry({ subSkills: { ...mine.subSkills, lv10: "Ingredient Finder S", lv25: "Helping Speed S" } })),
	).toBe(true);
	expect(samePokemon(entry({ nature: "Hardy" }), entry({ nature: "Serious" }))).toBe(true);
	// Another Pokémon: another nature, subskill or line.
	expect(samePokemon(mine, entry({ nature: "Lonely" }))).toBe(false);
	expect(samePokemon(mine, entry({ subSkills: { ...mine.subSkills, lv80: "Dream Shard Bonus" } }))).toBe(false);
	expect(samePokemon(mine, entry({ pokemonName: "Squirtle" }))).toBe(false);
});

test("importing adds only the Pokémon the box doesn't have, each box Pokémon matching once, and changes nothing else", () => {
	const mine = entry({ id: "mine", level: 25, skillLevel: 3, ribbon: 2 });
	const box = [mine];
	let n = 0;
	const plan = planImport(box, [entry({ id: "", pokemonName: "Charizard", level: 60 }), entry({ id: "", level: 60 })], () => `new${++n}`);
	expect(plan.inBox).toBe(1);
	// The second copy has no box Pokémon left to match.
	expect(plan.added.map((e) => [e.id, e.level])).toEqual([["new1", 60]]);
	expect(plan.box).toEqual([mine, plan.added[0]]);
	expect(box).toEqual([mine]);
});
