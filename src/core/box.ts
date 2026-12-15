import pokemons, { type IngredientName } from "../vendor/pokesleep-tool/data/pokemons";
import { getMaxSkillLevel, type MainSkillName, VersatileCandidates } from "../vendor/pokesleep-tool/util/MainSkill";
import Nature from "../vendor/pokesleep-tool/util/Nature";
import PokemonIv, { type IngredientType } from "../vendor/pokesleep-tool/util/PokemonIv";
import SubSkill, { type SubSkillType } from "../vendor/pokesleep-tool/util/SubSkill";
import SubSkillList from "../vendor/pokesleep-tool/util/SubSkillList";

export const subSkillLevels = ["lv10", "lv25", "lv50", "lv70", "lv80"] as const;
export type SubSkillLevel = (typeof subSkillLevels)[number];

/** A Pokémon the user owns, as entered on the Box screen. */
/** Good-Night Ribbon levels (see {@link BoxEntry.ribbon}). */
export type Ribbon = 1 | 2 | 3 | 4;
export const ribbons: Ribbon[] = [1, 2, 3, 4];
/** Hours slept with a Pokémon for each ribbon. */
export const ribbonHours: Record<Ribbon, number> = { 1: 200, 2: 500, 3: 1000, 4: 2000 };

/** A saved ribbon if it's one of the levels, else undefined (none). */
export function ribbonOf(entry: Pick<BoxEntry, "ribbon">): Ribbon | undefined {
	return ribbons.includes(entry.ribbon as Ribbon) ? entry.ribbon : undefined;
}

export interface BoxEntry {
	id: string;
	/** Optional name chosen by the user, shown instead of the generated label. */
	nickname?: string;
	pokemonName: string;
	level: number;
	/** Main skill level. Older saved entries may lack it; pokesleep-tool then uses its default. */
	skillLevel?: number;
	/** Ingredient combination, e.g. "ABC" means slot 1 = ing1, slot 2 = ing2, slot 3 = ing3. */
	ingredient: IngredientType;
	nature: string;
	/**
	 * A Neutralizing Mint was used: the nature keeps its name but loses its effects (both the raised and the
	 * lowered one). Only for natures with effects; ignored on neutral ones, as in the game.
	 */
	mint?: boolean;
	subSkills: Partial<Record<SubSkillLevel, SubSkillType | null>>;
	/**
	 * For a branching line (Ralts, Slowpoke, Eevee): the final form the user plans to evolve it into, used
	 * whenever it's counted as its final form ({@link evolveToFinal}). Missing: {@link defaultEvolution}.
	 */
	evolveTo?: string;
	/**
	 * Good-Night Ribbon, from the hours slept with it: 1 = 200 h, 2 = 500 h, 3 = 1,000 h, 4 = 2,000 h. Raises the
	 * carry limit (+1, +3, +6, +8 in all), and from 500 h makes a Pokémon that can still evolve help faster
	 * (as pokesleep-tool's model does). Missing: none.
	 */
	ribbon?: Ribbon;
	/**
	 * Kept in its current form: "Final evolution" leaves it as it is (a Chansey with a 2,000 h ribbon helps
	 * faster than a Blissey). Rarity and Rank still judge its final form. Only saved where it's offered,
	 * {@link keepFormHelpsFaster}.
	 */
	keepForm?: boolean;
	/**
	 * Mythical Pokémon (Mew, Darkrai) pick their own ingredient for each slot (Lv1, Lv30, Lv60) instead of an
	 * A/B/C combination; `ingredient` is then ignored. null: not chosen yet (a slot it hasn't reached, which the
	 * game fills only then). Missing or invalid slots: {@link mythIngredientsOf}.
	 */
	mythIngredients?: (IngredientName | null)[];
	/** Mew's "Versatile": the main skill it has learned (one of {@link versatileSkills}). Missing: Metronome. */
	versatileSkill?: MainSkillName;
	/** Set only on the solvers' level-scaled copies (never saved): the entry's real level. */
	scaledFrom?: number;
	/** Set only on the solvers' evolved copies (never saved): the Pokémon before evolving. */
	evolvedFrom?: string;
	/** Set only on the solvers' copies with Sub Skill Seeds applied (never saved): the subskills before. */
	seededFrom?: Partial<Record<SubSkillLevel, SubSkillType>>;
}

/** The next quality of a subskill (Helping Speed S → M, Inventory Up M → L), if there is one. */
export function nextSubSkill(name: SubSkillType): SubSkillType | undefined {
	const next = name.endsWith(" S") ? `${name.slice(0, -1)}M` : name.endsWith(" M") ? `${name.slice(0, -1)}L` : undefined;
	return SubSkill.allSubSkillNames.find((n) => n === next);
}

/**
 * The box as the solvers see it with Sub Skill Seeds used as far as they go: each unlocked subskill
 * (slot level ≤ the Pokémon's level) is upgraded one quality at a time (S → M → L) while the upgraded
 * subskill isn't already one of the Pokémon's subskills, since a Pokémon can't have the same subskill
 * twice. Repeats until nothing changes, so Inventory Up S + M ends as M + L. Returns the box itself
 * when off.
 */
export function maxSubSkillSeeds(box: BoxEntry[], on: boolean | undefined): BoxEntry[] {
	if (!on) return box;
	return box.map((e) => {
		const subSkills = { ...e.subSkills };
		const seededFrom: Partial<Record<SubSkillLevel, SubSkillType>> = {};
		for (let changed = true; changed; ) {
			changed = false;
			for (const lv of subSkillLevels) {
				const name = subSkills[lv];
				if (!name || e.level < Number(lv.slice(2))) continue;
				const next = nextSubSkill(name);
				if (!next || subSkillLevels.some((l) => subSkills[l] === next)) continue;
				seededFrom[lv] ??= name;
				subSkills[lv] = next;
				changed = true;
			}
		}
		return Object.keys(seededFrom).length === 0 ? e : { ...e, subSkills, seededFrom };
	});
}

/**
 * What a branching line evolves into by default: the form most players evolve it into for the job it's
 * kept for (Ralts and Slowpoke keep their skill; Eevee most often becomes Espeon). The user can choose
 * another ({@link BoxEntry.evolveTo}).
 */
export const defaultEvolution: Record<string, string> = {
	Ralts: "Gardevoir",
	Kirlia: "Gardevoir",
	Slowpoke: "Slowking",
	Eevee: "Espeon",
};

/**
 * The final forms a Pokémon can evolve into, when there's a choice (Ralts → Gardevoir or Gallade); empty
 * when it's final already, doesn't evolve, or has one path (Toxel's is decided by its nature).
 */
export function evolutionChoices(entry: Pick<BoxEntry, "pokemonName" | "nature">): string[] {
	try {
		const iv = toPokemonIv({ id: "", level: 30, ingredient: "AAA", subSkills: {}, ...entry });
		const finals = iv.decendants.filter((f) => f.id !== iv.pokemon.id);
		return finals.length > 1 ? finals.map((f) => f.name) : [];
	} catch {
		return [];
	}
}

/** The final form an entry is counted as: its only one, or for a branching line the user's choice or the default. */
export function finalFormOf(entry: BoxEntry): string | undefined {
	const choices = evolutionChoices(entry);
	if (choices.length === 0) return undefined;
	return [entry.evolveTo, defaultEvolution[entry.pokemonName]].find((name) => name && choices.includes(name));
}

/**
 * The box as the solvers see it with "max main skill": every Pokémon's main skill at its maximum level
 * (as Main Skill Seeds would take it). Apply after {@link evolveToFinal}: the evolved skill's maximum counts.
 * Returns the box itself when off.
 */
export function maxMainSkill(box: BoxEntry[], on: boolean | undefined): BoxEntry[] {
	if (!on) return box;
	return box.map((e) => {
		try {
			const skillLevel = getMaxSkillLevel(toPokemonIv(e).pokemon.skill);
			return e.skillLevel === skillLevel ? e : { ...e, skillLevel };
		} catch {
			return e;
		}
	});
}

/**
 * The box as the solvers see it with "final evolution": every Pokémon that can still evolve becomes its
 * final form, with the main skill level +1 per evolution (capped at the new skill's maximum), as
 * pokesleep-tool's "evolved" option does. Lines that branch (Eevee, Ralts, Slowpoke) become the form the
 * user chose, or {@link defaultEvolution}; Toxel evolves by nature. Ingredients, nature, subskills and the
 * ribbon stay. Pokémon kept in their form ({@link BoxEntry.keepForm}) don't evolve. Returns the box itself
 * when off.
 */
export function evolveToFinal(box: BoxEntry[], on: boolean | undefined): BoxEntry[] {
	if (!on) return box;
	return box.map((e) => {
		if (e.keepForm) return e;
		try {
			const iv = toPokemonIv(e);
			// A branching line: the chosen (or default) form; one with no choice made and no default stays.
			const branch = finalFormOf(e);
			const finals = branch ? iv.decendants.filter((f) => f.name === branch) : iv.decendants;
			// Already final, doesn't evolve, or a branching line without a choice (Toxel's is decided by nature).
			if (finals.length !== 1 || finals[0].id === iv.pokemon.id) return e;
			const final = finals[0];
			const evolved = iv.clone({ pokemonName: final.name });
			const skillLevel = Math.min(evolved.skillLevel, getMaxSkillLevel(final.skill));
			return { ...e, pokemonName: final.name, skillLevel, evolvedFrom: e.pokemonName };
		} catch {
			return e;
		}
	});
}

/**
 * The box as Rarity and Rank judge it: what the Pokémon were born with, so without ribbons (earned by sleeping
 * with them) and every Pokémon evolved to its final form, kept forms too. Entries without either stay as they are.
 */
export function forRating(box: BoxEntry[]): BoxEntry[] {
	return evolveToFinal(
		box.map((e) => {
			if (e.ribbon === undefined && e.keepForm === undefined) return e;
			const { ribbon: _r, keepForm: _k, ...rest } = e;
			return rest;
		}),
		true,
	);
}


/**
 * The helping time (seconds) of an entry as it is and, if it can evolve, as its final form, both without Helping
 * Bonus teammates: what a ribbon's speed-up weighs against. Undefined if it can't evolve (or isn't known).
 */
export function formSpeeds(entry: BoxEntry): { current: number; final: number; finalName: string } | undefined {
	try {
		const [final] = evolveToFinal([{ ...entry, keepForm: false }], true);
		if (!final.evolvedFrom) return undefined;
		return {
			current: toPokemonIv(entry).frequencyWithHelpingBonus(0),
			final: toPokemonIv(final).frequencyWithHelpingBonus(0),
			finalName: final.pokemonName,
		};
	} catch {
		return undefined;
	}
}

/**
 * Whether keeping it in its form is worth offering: its ribbon makes it help faster than its final form would
 * (a 2,000 h Chansey than a Blissey). True for only a few lines (Onix, Chansey, Murkrow, Slakoth's); evolving
 * is better for the rest.
 */
export function keepFormHelpsFaster(entry: BoxEntry): boolean {
	const speeds = formSpeeds(entry);
	return !!speeds && speeds.current < speeds.final;
}

/**
 * The box as the solvers see it with level scaling: every Pokémon below `level` is treated as being at
 * `level` (its ingredient slots and subskills unlock accordingly); the real level is kept in `scaledFrom`.
 * Returns the box itself when scaling is off.
 */
export function scaleLevels(box: BoxEntry[], level: number | null | undefined): BoxEntry[] {
	if (!level || level <= 1) return box;
	return box.map((e) => (e.level >= level ? e : { ...e, level, scaledFrom: e.level }));
}

/** Whether a Neutralizing Mint can be used on a nature (not on a neutral one: it has no effects to remove). */
export function canMint(nature: string): boolean {
	return !new Nature(nature).isNeautral;
}

/** Whether the entry's nature effects are removed by a Neutralizing Mint. */
export function isMinted(entry: Pick<BoxEntry, "nature" | "mint">): boolean {
	return !!entry.mint && canMint(entry.nature);
}

/**
 * The nature the numbers work with: a minted nature works exactly like a neutral one (Serious stands in for
 * it), otherwise the entry's own. For code that evaluates natures by name (Rarity, Rank).
 */
export function effectiveNature(entry: Pick<BoxEntry, "nature" | "mint">): string {
	return isMinted(entry) ? "Serious" : entry.nature;
}

/** The skills Mew's "Versatile" can be (learned with a Eureka Seed). */
export const versatileSkills: readonly MainSkillName[] = VersatileCandidates;
/** What Mew has learned when nothing's chosen (as in pokesleep-tool). */
export const defaultVersatileSkill: MainSkillName = "Metronome";

const pokemonByName = new Map(pokemons.map((p) => [p.name, p]));

/** Whether a Pokémon picks its own ingredient for each slot (Mew, Darkrai) instead of an A/B/C combination. */
export function picksIngredients(pokemonName: string): boolean {
	return pokemonByName.get(pokemonName)?.mythIng !== undefined;
}

/** Whether a Pokémon's main skill is "Versatile" (Mew), whose learned skill is chosen. */
export function hasVersatileSkill(pokemonName: string): boolean {
	return pokemonByName.get(pokemonName)?.skill === "Versatile";
}

/** For a mythical Pokémon: the ingredients each slot (Lv1, Lv30, Lv60) can be, with their amounts there. */
export function mythIngredientChoices(pokemonName: string): { name: IngredientName; count: number }[][] {
	const mythIng = pokemonByName.get(pokemonName)?.mythIng;
	if (!mythIng) return [];
	return (["c1", "c2", "c3"] as const).map((c) => mythIng.filter((m) => m[c] > 0).map((m) => ({ name: m.name, count: m[c] })));
}

/** Level at which each ingredient slot (Lv1, Lv30, Lv60) unlocks. */
export const slotUnlockLevels = [1, 30, 60];

/** The level a Pokémon really is (not the solvers' level-scaled one): which ingredient slots it has reached. */
const realLevel = (entry: Pick<BoxEntry, "level" | "scaledFrom">) => entry.scaledFrom ?? entry.level;

/** The species' usual ingredient in a slot, if it has one there (Mew: Fancy Egg, Fiery Herb; Darkrai: Bean Sausage). */
function usualIngredient(pokemonName: string, slot: number): IngredientName | undefined {
	const p = pokemonByName.get(pokemonName);
	const name = [p?.ing1?.name, p?.ing2?.name, p?.ing3?.name][slot];
	return mythIngredientChoices(pokemonName)[slot]?.some((c) => c.name === name) ? name : undefined;
}

/**
 * Whether a mythical Pokémon's slot can be without an ingredient: one it hasn't reached yet and that has no
 * usual one. Mew's Lv1 and Lv30 slots always have one (as in the game); its Lv60 slot and Darkrai's Lv30 and
 * Lv60 slots get theirs only once reached.
 */
export function canLeaveSlotEmpty(entry: Pick<BoxEntry, "pokemonName" | "level" | "scaledFrom">, slot: number): boolean {
	return realLevel(entry) < slotUnlockLevels[slot] && !usualIngredient(entry.pokemonName, slot);
}

/**
 * A mythical Pokémon's ingredient in each slot: the saved one if it can be there; else none (null) where the
 * slot can be empty ({@link canLeaveSlotEmpty}); else the species' usual one (as pokesleep-tool has them), else
 * the slot's first choice.
 */
export function mythIngredientsOf(
	entry: Pick<BoxEntry, "pokemonName" | "mythIngredients" | "level" | "scaledFrom">,
): (IngredientName | null)[] {
	return mythIngredientChoices(entry.pokemonName).map((choices, i) => {
		const saved = choices.find((c) => c.name === entry.mythIngredients?.[i]);
		if (saved) return saved.name;
		if (canLeaveSlotEmpty(entry, i)) return null;
		return usualIngredient(entry.pokemonName, i) ?? choices[0].name;
	});
}

/** The learned skill of a Pokémon with "Versatile" (Mew): the saved one if it's a candidate, else Metronome. */
export function versatileSkillOf(entry: Pick<BoxEntry, "versatileSkill">): MainSkillName {
	return entry.versatileSkill && versatileSkills.includes(entry.versatileSkill) ? entry.versatileSkill : defaultVersatileSkill;
}

export function toPokemonIv(entry: BoxEntry): PokemonIv {
	const [mythIng1, mythIng2, mythIng3] = mythIngredientsOf(entry);
	const subSkills: Partial<Record<SubSkillLevel, SubSkill | null>> = {};
	for (const lv of subSkillLevels) {
		const name = entry.subSkills[lv];
		subSkills[lv] = name ? new SubSkill(name) : null;
	}
	return new PokemonIv({
		pokemonName: entry.pokemonName,
		level: entry.level,
		...(entry.skillLevel !== undefined && { skillLevel: entry.skillLevel }),
		ingredient: entry.ingredient,
		nature: new Nature(entry.nature, isMinted(entry)),
		subSkills: new SubSkillList(subSkills),
		ribbon: ribbonOf(entry) ?? 0,
		// pokesleep-tool values Mew's learned skill with that skill's own trigger rate (getMewSkillRate). A slot not
		// chosen yet gathers nothing once the solvers scale the level past it.
		...(mythIng1 && { mythIng1, mythIng2: mythIng2 ?? "unknown", mythIng3: mythIng3 ?? "unknown" }),
		...(hasVersatileSkill(entry.pokemonName) && { versatileSkill: versatileSkillOf(entry) }),
	});
}
