/**
 * Importing a box exported from another site: iqdooh.top's box export (a JSON file of `{ version, exportedAt,
 * entries }`), merged into this box without removing anything.
 */
import pokemons, { type PokemonData } from "../vendor/pokesleep-tool/data/pokemons";
import Nature, { type NatureEffect } from "../vendor/pokesleep-tool/util/Nature";
import type { IngredientType } from "../vendor/pokesleep-tool/util/PokemonIv";
import type { SubSkillType } from "../vendor/pokesleep-tool/util/SubSkill";
import { type BoxEntry, evolutionChoices, picksIngredients, type SubSkillLevel, subSkillLevels } from "./box";

/** One Pokémon in iqdooh.top's export (only the fields used here). */
interface IqdoohEntry {
	/** "#004", or with a form, "#194-1" (Paldean Wooper). */
	dex: string;
	/** Species name, in Simplified Chinese. */
	name?: string;
	/** The name shown in the game: the species name, unless renamed (or evolved since: it keeps the old name). */
	nickname?: string;
	/** The level it's judged at there; levelReal is its actual level. */
	level?: number;
	levelReal?: number;
	/** Subskill codes, in unlock order. */
	selected?: (string | null)[];
	/** The nature's raised and lowered effects; both null for a neutral nature. */
	incAttr?: string | null;
	decAttr?: string | null;
	/** Lv30 and Lv60 ingredients: "a", "b" or "c" (Lv1 is always the first). */
	ingChoice2?: string | null;
	ingChoice3?: string | null;
	/** For a branching line: the dex number of the form it's to evolve into, e.g. "#196" (Espeon). */
	pvpBranchPick?: string;
}

const natureEffects: Record<string, NatureEffect> = {
	H: "Speed of help",
	S: "Main skill chance",
	F: "Ingredient finding",
	E: "EXP gains",
	V: "Energy recovery",
};

const subSkillCodes: Record<string, SubSkillType> = {
	fruitS: "Berry Finding S",
	dream: "Dream Shard Bonus",
	energy: "Energy Recovery Bonus",
	helperBonus: "Helping Bonus",
	expR: "Research EXP Bonus",
	expSleep: "Sleep EXP Bonus",
	lvS: "Skill Level Up S",
	lvM: "Skill Level Up M",
	speedS: "Helping Speed S",
	speedM: "Helping Speed M",
	ingS: "Ingredient Finder S",
	ingM: "Ingredient Finder M",
	invS: "Inventory Up S",
	invM: "Inventory Up M",
	invL: "Inventory Up L",
	skillS: "Skill Trigger S",
	skillM: "Skill Trigger M",
};

/** Pumpkaboo and Gourgeist's sizes, as their names give them: "南瓜精(中)". Jumbo first: it contains "大". */
const sizeWords: [string, string][] = [
	["特大", "Jumbo"],
	["小", "Small"],
	["中", "Medium"],
	["大", "Large"],
];

/** A Pokémon read from the file, ready to add (its id is empty). */
export interface ImportedPokemon {
	entry: BoxEntry;
	/** Its form couldn't be told for sure (a species with several forms): the base form is assumed. */
	formGuessed?: boolean;
	/** Subskill codes this importer doesn't know (left empty). */
	unknownSubSkills?: string[];
}

export interface ImportedBox {
	pokemon: ImportedPokemon[];
	/** Entries naming a Pokémon this calculator doesn't have, by the name in the file. */
	unknown: string[];
}

export class BoxFileError extends Error {}

function speciesOf(raw: IqdoohEntry): { pokemon: PokemonData; guessed: boolean } | undefined {
	const m = /^#?(\d+)(?:-(\d+))?$/.exec(String(raw.dex ?? "").trim());
	if (!m) return undefined;
	const forms = pokemons.filter((p) => p.id === Number(m[1]));
	if (forms.length <= 1) return forms[0] && { pokemon: forms[0], guessed: false };
	const size = sizeWords.find(([word]) => raw.name?.includes(word))?.[1];
	const sized = size && forms.find((p) => p.form === size);
	if (sized) return { pokemon: sized, guessed: false };
	// "-1": the first form after the base one (Wooper → Paldean Wooper; Vulpix → Alolan Vulpix).
	if (m[2] !== undefined && forms[Number(m[2])]) {
		return { pokemon: forms[Number(m[2])], guessed: forms.length > 2 };
	}
	// No suffix: the base form, which the file marks forms apart from.
	const base = forms.find((p) => !p.form);
	return { pokemon: base ?? forms[0], guessed: !base };
}

function natureOf(inc: string | null | undefined, dec: string | null | undefined): string {
	const up = inc ? natureEffects[inc] : undefined;
	const down = dec ? natureEffects[dec] : undefined;
	if (!up || !down) return "Serious";
	return Nature.allNatures.find((n) => n.upEffect === up && n.downEffect === down)?.name ?? "Serious";
}

/** "a"/"b"/"c" as a slot's letter, falling back to A where the Pokémon has no such ingredient. */
function letterOf(choice: string | null | undefined, pokemon: PokemonData): "A" | "B" | "C" {
	const letter = String(choice ?? "a").toUpperCase();
	if (letter === "B" && pokemon.ing2 && !pokemon.ing2.name.startsWith("unknown")) return "B";
	if (letter === "C" && pokemon.ing3 && !pokemon.ing3.name.startsWith("unknown")) return "C";
	return "A";
}

/** Reads an iqdooh.top box export. Throws {@link BoxFileError} if the text isn't one. */
export function readIqdoohExport(text: string): ImportedBox {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new BoxFileError("not JSON");
	}
	const entries = (data as { entries?: unknown })?.entries;
	if (!Array.isArray(entries) || !entries.every((e) => e && typeof e === "object" && "dex" in e)) {
		throw new BoxFileError("not an iqdooh.top box export");
	}
	const result: ImportedBox = { pokemon: [], unknown: [] };
	for (const raw of entries as IqdoohEntry[]) {
		const species = speciesOf(raw);
		if (!species) {
			result.unknown.push(raw.name || raw.nickname || String(raw.dex));
			continue;
		}
		const { pokemon } = species;
		const level = Math.min(100, Math.max(1, Math.round(Number(raw.levelReal ?? raw.level) || 1)));
		const subSkills: BoxEntry["subSkills"] = {};
		const unknownSubSkills: string[] = [];
		(raw.selected ?? []).slice(0, subSkillLevels.length).forEach((code, i) => {
			if (!code) return;
			const name = subSkillCodes[code];
			if (name) subSkills[subSkillLevels[i] as SubSkillLevel] = name;
			else unknownSubSkills.push(code);
		});
		const mythical = picksIngredients(pokemon.name);
		const entry: BoxEntry = {
			id: "",
			pokemonName: pokemon.name,
			level,
			ingredient: mythical
				? "AAA"
				: (`A${letterOf(raw.ingChoice2, pokemon)}${letterOf(raw.ingChoice3, pokemon)}` as IngredientType),
			// Mew and Darkrai's nature has no effects.
			nature: mythical ? "Serious" : natureOf(raw.incAttr, raw.decAttr),
			subSkills,
		};
		if (raw.nickname && raw.nickname !== raw.name) entry.nickname = raw.nickname;
		const evolveTo = raw.pvpBranchPick && pokemons.find((p) => p.id === Number(raw.pvpBranchPick?.replace(/^#/, "")))?.name;
		if (evolveTo && evolutionChoices(entry).includes(evolveTo)) entry.evolveTo = evolveTo;
		result.pokemon.push({
			entry,
			...(species.guessed ? { formGuessed: true } : {}),
			...(unknownSubSkills.length ? { unknownSubSkills } : {}),
		});
	}
	return result;
}

const ancestorOf = (name: string) => {
	const p = pokemons.find((x) => x.name === name);
	return p ? `${p.ancestor ?? p.id}|${p.form ?? ""}` : name;
};

/** A subskill without its quality, which Sub Skill Seeds raise in the game (Helping Speed S → M). */
const subSkillKind = (name: string | null | undefined) => (name ? name.replace(/ [SML]$/, "") : null);

/** A nature, with all neutral ones alike: the file only says a nature has no effects, not which one it is. */
const natureKind = (name: string) => (new Nature(name).isNeautral ? "neutral" : name);

/**
 * The same Pokémon: same evolution line (it may have evolved since), nature and subskills, each of any quality
 * (a Sub Skill Seed may have raised one since) and in any order (one entered in the wrong slot). Its level,
 * ingredients and name can differ.
 */
export function samePokemon(a: BoxEntry, b: BoxEntry): boolean {
	const kinds = (e: BoxEntry) => JSON.stringify(subSkillLevels.map((lv) => subSkillKind(e.subSkills[lv]) ?? "").sort());
	return (
		ancestorOf(a.pokemonName) === ancestorOf(b.pokemonName) &&
		natureKind(a.nature) === natureKind(b.nature) &&
		kinds(a) === kinds(b)
	);
}

export interface ImportPlan {
	/** New to the box, with new ids. */
	added: BoxEntry[];
	/** Already in the box ({@link samePokemon}): left as they are there. */
	inBox: number;
	/** The box after the import: the new ones at the end. Nothing is changed or removed. */
	box: BoxEntry[];
}

/**
 * How importing would change the box: the Pokémon it doesn't have yet are added, each matching at most one
 * in the box. The ones it has are left alone, since the box is the more up-to-date record (iqdooh.top's
 * level is the one it judges a Pokémon at, not its real level, and subskills may have been raised since).
 */
export function planImport(box: BoxEntry[], imported: BoxEntry[], newId: () => string): ImportPlan {
	const taken = new Set<number>();
	const added: BoxEntry[] = [];
	for (const entry of imported) {
		const i = box.findIndex((b, i) => !taken.has(i) && samePokemon(b, entry));
		if (i >= 0) taken.add(i);
		else added.push({ ...entry, id: newId() });
	}
	return { added, inBox: imported.length - added.length, box: [...box, ...added] };
}
