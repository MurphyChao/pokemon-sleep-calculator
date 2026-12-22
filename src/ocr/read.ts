/**
 * Reads a Pokémon details screenshot into a box entry: species, level, main skill level, nature,
 * subskills (OCR + fuzzy matching against the game's names) and ingredients (icon matching).
 */
import {
	type BoxEntry,
	canMint,
	mythIngredientChoices,
	canLeaveSlotEmpty,
	mythIngredientsOf,
	type SubSkillLevel,
	subSkillLevels,
	versatileSkills,
} from "../core/box";
import jaData from "../vendor/pokesleep-tool/i18n/ja/data.json";
import jaPokemons from "../vendor/pokesleep-tool/i18n/ja/pokemons.json";
import jaSkills from "../vendor/pokesleep-tool/i18n/ja/skills.json";
import zhData from "../vendor/pokesleep-tool/i18n/zh-TW/data.json";
import zhPokemons from "../vendor/pokesleep-tool/i18n/zh-TW/pokemons.json";
import zhSkills from "../vendor/pokesleep-tool/i18n/zh-TW/skills.json";
import pokemons, { type IngredientName } from "../vendor/pokesleep-tool/data/pokemons";
import { getMaxSkillLevel, type MainSkillName } from "../vendor/pokesleep-tool/util/MainSkill";
import Nature from "../vendor/pokesleep-tool/util/Nature";
import type { IngredientType } from "../vendor/pokesleep-tool/util/PokemonIv";
import SubSkill, { type SubSkillType } from "../vendor/pokesleep-tool/util/SubSkill";
import { binarizeText, clampRect, crop, pixel, type Rect, type RgbaImage } from "./image";
import { type IconMatch, matchIngredientIcon } from "./ingredients";
import { boxRarity, detectLayout, LayoutError, type Rarity } from "./layout";
import { bestMatch, type Candidate, normalize } from "./match";
import { type IconReference, matchPokemonIcon, normalizeIcon } from "./pokemonIcon";

/** Reads one line of text from a prepared (black on white) image. */
export interface TextReader {
	/** `digits`: only "Lv." and digits; `chars`: only these characters (overrides `digits`). */
	read(img: RgbaImage, opts?: { digits?: boolean; chars?: string }): Promise<string>;
}

export type ImportWarning =
	| "layout"
	| "pokemon"
	/** Several forms share the name shown in the game (e.g. Pumpkaboo sizes) and the icons didn't tell them apart. */
	| "form"
	/** The icon and the name point to different Pokémon (the icon was used); see iconPokemon / namePokemon. */
	| "iconName"
	| "level"
	| "skillLevel"
	| "nature"
	| "ingredients"
	/** A mythical Pokémon's Lv1 ingredient is behind the name card (it was left at the usual one). */
	| "lv1Ingredient"
	/** Mew's learned skill (in brackets after "Versatile") wasn't recognized. */
	| "versatileSkill"
	| SubSkillLevel;

export interface ScreenshotReading {
	/** Entry ready for review; pokemonName is "" when the species wasn't recognized. */
	entry: BoxEntry;
	/** Fields that couldn't be read and were left at a default. */
	warnings: ImportWarning[];
	/**
	 * Best-matching ingredient for the Lv30 / Lv60 icons, also when the species is unknown; and for the Lv1 icon
	 * when it isn't behind the name card (only mythical Pokémon need it).
	 */
	ingredientIcons?: { lv1?: IngredientName; lv30?: IngredientName; lv60?: IngredientName };
	/** Raw OCR text, for debugging. */
	raw: Record<string, string>;
	/** The Pokémon's icon from the name card, normalized (see pokemonIcon.ts), to learn from once confirmed. */
	pokemonIcon?: RgbaImage;
	/** Pokémon recognized from the icon, if any. */
	iconPokemon?: string;
	/** Pokémon recognized from the name, if any (a nickname or a misreading gives none). */
	namePokemon?: string;
}

type Translations = { subskill: Record<string, string>; natures: Record<string, string> };
const zh = zhData as unknown as Translations;
const ja = jaData as unknown as Translations;
const zhNames = (zhPokemons as { pokemons: Record<string, string> }).pokemons;
const jaNames = (jaPokemons as { pokemons: Record<string, string> }).pokemons;

const names = (en: string, ...maps: Record<string, string>[]) => [en, ...maps.map((m) => m[en]).filter(Boolean)];

const subSkillCandidates: (Candidate<SubSkillType> & { rarity: Rarity })[] = SubSkill.allSubSkills.map((s) => ({
	key: s.name,
	names: names(s.name, zh.subskill, ja.subskill),
	rarity: s.isGold ? "gold" : s.isBlue ? "blue" : "white",
}));
const natureCandidates: Candidate<string>[] = Nature.allNatures.map((n) => ({
	key: n.name,
	names: names(n.name, zh.natures, ja.natures),
}));
/** "南瓜精 (小顆種)" → "南瓜精": the game shows forms without the part in brackets. */
const withoutForm = (name: string) => name.replace(/\s*[(（].*?[)）]/g, "");

const pokemonCandidates: (Candidate<string> & { shown: string[] })[] = pokemons.map((p) => {
	const shown = names(p.name, zhNames, jaNames).map(withoutForm);
	return { key: p.name, names: [...new Set([...names(p.name, zhNames, jaNames), ...shown])], shown };
});

type SkillNames = { skills: Record<string, { name: string } | string> };
const skillName = (en: string, lang: SkillNames) => {
	const skill = lang.skills[en];
	return typeof skill === "object" ? skill.name : undefined;
};
/**
 * Mew's main skill as the game shows it: "Versatile (<learned skill>)", e.g. "十項全能（揮指）", the learned
 * skill without its own bracketed part ("能量填充S (隨機)" shows as "能量填充S").
 */
const versatileCandidates: Candidate<MainSkillName>[] = versatileSkills.map((skill) => ({
	key: skill,
	names: [
		`Versatile (${withoutForm(skill)})`,
		...([zhSkills, jaSkills] as unknown as SkillNames[]).flatMap((lang) => {
			const [versatile, learned] = [skillName("Versatile", lang), skillName(skill, lang)];
			return versatile && learned ? [`${versatile}（${withoutForm(learned)}）`] : [];
		}),
	],
}));

/** A main skill (without any bracketed part) by its names in each language, with and without that part. */
const mainSkillCandidate = (skill: string): Candidate<string> => {
	const full = Object.keys(zhSkills.skills).filter((en) => withoutForm(en) === skill);
	const shown = [skill, ...([zhSkills, jaSkills] as unknown as SkillNames[]).flatMap((lang) => full.map((en) => skillName(en, lang)))];
	return { key: skill, names: [...new Set(shown.flatMap((n) => (n ? [n, withoutForm(n)] : [])))] };
};

/**
 * A subskill box with nothing in it ("-"), as mythical Pokémon have until they learn one: the faint dash reads
 * as nothing or a single stray character ("~", "旬"), where every subskill's name has at least three.
 */
const isEmptyBox = (text: string) => normalize(text).length <= 1;

/** Pokémon (forms) shown in the game under the same name as `name`, base form first. */
export function formsSharingName(name: string): string[] {
	const shown = pokemonCandidates.find((c) => c.key === name)?.shown ?? [];
	return pokemonCandidates.filter((c) => c.shown.some((n) => shown.includes(n))).map((c) => c.key);
}

/** The mint leaf's dark green outline (about rgb(50, 184, 51)); the nature box's own green has more blue. */
const isLeafGreen = (r: number, g: number, b: number) => g > 150 && r < 110 && b < 90 && g - r > 80;
/**
 * Share of leaf-green pixels around the nature box's corner above which it has a mint leaf: 2.7% in an
 * original screenshot, 0.9% in a copy shrunk by a chat app, 0 without a mint (125 screenshots so far).
 */
const minLeafShare = 0.003;

function leafShare(img: RgbaImage, rect: Rect): number {
	const r = clampRect(img, rect);
	let n = 0;
	for (let y = r.y; y < r.y + r.height; y++) {
		for (let x = r.x; x < r.x + r.width; x++) if (isLeafGreen(...pixel(img, x, y))) n++;
	}
	return r.width * r.height ? n / (r.width * r.height) : 0;
}

function readLevel(text: string): number | undefined {
	const m = text.normalize("NFKC").match(/L\s*[vV][.,]?\s*(\d{1,3})/) ?? text.normalize("NFKC").match(/(\d{1,3})/);
	const n = m ? Number(m[1]) : Number.NaN;
	return n >= 1 && n <= 100 ? n : undefined;
}

function withoutLevel(text: string): string {
	return text.normalize("NFKC").replace(/L\s*[vV][.,]?\s*\d{0,3}/, "").replace(/\d/g, "");
}

/** Letter of the first ingredient slot (A, B, C) holding `ingredient`. */
function slotLetter(slots: (IngredientName | undefined)[], ingredient: IngredientName): string {
	return "ABC"[slots.indexOf(ingredient)];
}

/**
 * Reads a "Pokémon details" screenshot. The species comes from the icon on the name card when one of
 * `pokemonIcons` matches it confidently, otherwise from the name (which also gives the level); a form
 * sharing the name (e.g. Pumpkaboo sizes) is then chosen by the ingredient icons.
 */
export async function readScreenshot(
	img: RgbaImage,
	reader: TextReader,
	ingredientIcons: Partial<Record<IngredientName, RgbaImage>>,
	pokemonIcons: IconReference[] = [],
): Promise<ScreenshotReading> {
	const warnings: ImportWarning[] = [];
	const raw: Record<string, string> = {};
	const entry: BoxEntry = { id: "", pokemonName: "", level: 30, ingredient: "AAA", nature: "Serious", subSkills: {} };

	let layout: ReturnType<typeof detectLayout>;
	try {
		layout = detectLayout(img);
	} catch (e) {
		if (e instanceof LayoutError) return { entry, warnings: ["layout"], raw };
		throw e;
	}
	const readText = (rect: (typeof layout)["nature"], opts?: { digits?: boolean }) =>
		reader.read(binarizeText(crop(img, rect)), opts);

	// Name card: "Lv. 22 古月鳥"
	raw.name = await readText(layout.nameLine);
	const level = readLevel(raw.name);
	if (level) entry.level = level;
	else warnings.push("level");
	const namePokemon = bestMatch(withoutLevel(raw.name), pokemonCandidates, { partial: true })?.key;
	// Forms that share a name look alike: their references count as one Pokémon (the ingredients decide).
	const pokemonIcon = normalizeIcon(img, layout.nameIcon);
	const iconPokemon = matchPokemonIcon(
		pokemonIcon,
		pokemonIcons.map((r) => ({ ...r, pokemonName: formsSharingName(r.pokemonName)[0] ?? r.pokemonName })),
	)?.pokemonName;
	const found = iconPokemon ?? namePokemon;
	const forms = found ? formsSharingName(found) : [];
	if (found) entry.pokemonName = forms[0];
	else warnings.push("pokemon");
	if (iconPokemon && namePokemon && !forms.includes(namePokemon)) warnings.push("iconName");
	// Choose among same-named forms by their ingredients (below); the main skill level check uses the first.
	let species = pokemons.find((p) => p.name === entry.pokemonName);
	// Mew and Darkrai: their own ingredient per slot, and subskill boxes that can be empty.
	const mythical = species?.mythIng !== undefined;

	raw.skillLevel = await readText(layout.skillLevel, { digits: true });
	const skillLevel = readLevel(raw.skillLevel);
	if (skillLevel && (!species || skillLevel <= getMaxSkillLevel(species.skill))) entry.skillLevel = skillLevel;
	else warnings.push("skillLevel");

	for (const cell of layout.subSkills) {
		const text = await readText(cell.text);
		raw[cell.level] = text;
		if (mythical && isEmptyBox(text)) {
			entry.subSkills[cell.level] = null;
			continue;
		}
		const rarity = boxRarity(img, cell.background);
		// The box colour narrows it down; fall back to all subskills if the colour was misjudged.
		const match =
			bestMatch(
				text,
				subSkillCandidates.filter((c) => c.rarity === rarity),
			) ?? bestMatch(text, subSkillCandidates, { maxScore: 0.25 });
		entry.subSkills[cell.level] = match?.key ?? null;
		if (!match) warnings.push(cell.level);
	}
	// The same subskill can't appear twice; keep the closer reading and flag the other.
	const seen = new Set<string>();
	for (const lv of subSkillLevels) {
		const s = entry.subSkills[lv];
		if (s && seen.has(s)) {
			entry.subSkills[lv] = null;
			warnings.push(lv);
		}
		if (s) seen.add(s);
	}

	// Mew and Darkrai's natures are always neutral (the name changes nothing): not read, so a screenshot scrolled
	// up to show the Lv1 ingredient (which puts the nature under the bottom bar) still reads in full.
	if (!mythical) {
		raw.nature = await readText(layout.nature);
		const nature = bestMatch(raw.nature, natureCandidates);
		if (nature) entry.nature = nature.key;
		else warnings.push("nature");
		// A Neutralizing Mint shows as a mint leaf on the nature box's corner (only natures with effects can have one).
		if (canMint(entry.nature) && leafShare(img, layout.mintLeaf) > minLeafShare) entry.mint = true;
	}

	// Ingredients: Lv1 is always slot A (and is usually hidden behind the name card).
	// Lv30 is A or B, Lv60 is A, B or C.
	const all = Object.keys(ingredientIcons) as IngredientName[];
	const best = (area: (typeof layout.ingredients)["lv30"], candidates: IngredientName[]): IconMatch | undefined =>
		matchIngredientIcon(img, area, ingredientIcons, candidates)[0];
	const icons = {
		...(layout.lv1Visible && { lv1: best(layout.ingredients.lv1, all)?.ingredient }),
		lv30: best(layout.ingredients.lv30, all)?.ingredient,
		lv60: best(layout.ingredients.lv60, all)?.ingredient,
	};
	if (mythical && species) {
		// Each slot shows its ingredient (faded if not reached yet), except one not decided yet ("—", see
		// canLeaveSlotEmpty): the best of what can be there. The Lv1 slot behind the name card keeps the usual one.
		const areas = [layout.ingredients.lv1, layout.ingredients.lv30, layout.ingredients.lv60];
		const pokemonName = species.name;
		const seen = mythIngredientChoices(pokemonName).map((choices, slot) => {
			if (canLeaveSlotEmpty({ pokemonName, level: entry.level }, slot) || (slot === 0 && !layout.lv1Visible)) {
				return null;
			}
			return best(areas[slot], choices.map((c) => c.name))?.ingredient ?? null;
		});
		entry.mythIngredients = mythIngredientsOf({ pokemonName: species.name, level: entry.level, mythIngredients: seen });
		if (!layout.lv1Visible) warnings.push("lv1Ingredient");
		if (species.skill === "Versatile") {
			raw.skillName = await readText(layout.skillName);
			const learned = bestMatch(raw.skillName, versatileCandidates);
			if (learned) entry.versatileSkill = learned.key;
			else warnings.push("versatileSkill");
		}
		return finish();
	}
	const readings = forms.flatMap((name) => {
		const p = pokemons.find((x) => x.name === name);
		if (!p) return [];
		const slots = [p.ing1?.name, p.ing2?.name, p.ing3?.name];
		const options = (n: number) => [...new Set(slots.slice(0, n).filter((s): s is IngredientName => !!s))];
		const lv30 = best(layout.ingredients.lv30, options(2));
		const lv60 = best(layout.ingredients.lv60, options(3));
		if (!lv30 || !lv60) return [];
		const ingredient = `A${slotLetter(slots, lv30.ingredient)}${slotLetter(slots, lv60.ingredient)}` as IngredientType;
		return [{ name, ingredient, distance: lv30.distance + lv60.distance, slots: slots.join() }];
	});
	if (readings.length > 0) {
		let top = readings.reduce((a, b) => (b.distance < a.distance ? b : a));
		// Forms with the same ingredients can't be told apart by the icons, but their main skill may differ
		// (Pikachu and Eevee (Holiday) have Dream Shard Magnet S): read its name.
		const tied = readings.filter((r) => r.slots === top.slots);
		if (tied.length > 1) {
			const bySkill = await formBySkill(tied.map((r) => r.name));
			const chosen = bySkill && tied.find((r) => r.name === bySkill);
			if (chosen) top = chosen;
			else warnings.push("form");
		}
		entry.pokemonName = top.name;
		entry.ingredient = top.ingredient;
		species = pokemons.find((p) => p.name === top.name);
	} else {
		warnings.push("ingredients");
		if (forms.length > 1) warnings.push("form");
	}
	return finish();

	/**
	 * The one of `forms` whose main skill the screenshot shows, if only one has it. Skills differing only in a
	 * bracketed part ("Charge Strength S (Random)") count as the same, as the game may not show it.
	 */
	async function formBySkill(forms: string[]): Promise<string | undefined> {
		const skillOf = (name: string) => withoutForm(pokemons.find((p) => p.name === name)?.skill ?? "");
		const skills = [...new Set(forms.map(skillOf))];
		if (skills.length < 2) return undefined;
		raw.skillName = await readText(layout.skillName);
		const match = bestMatch(raw.skillName, skills.map(mainSkillCandidate));
		const withSkill = match ? forms.filter((f) => skillOf(f) === match.key) : [];
		return withSkill.length === 1 ? withSkill[0] : undefined;
	}

	function finish(): ScreenshotReading {
		if (entry.skillLevel && species && entry.skillLevel > getMaxSkillLevel(species.skill)) {
			entry.skillLevel = undefined;
			warnings.push("skillLevel");
		}
		return {
			entry,
			warnings,
			ingredientIcons: icons,
			raw,
			pokemonIcon,
			...(iconPokemon && { iconPokemon }),
			...(namePokemon && { namePokemon }),
		};
	}
}
