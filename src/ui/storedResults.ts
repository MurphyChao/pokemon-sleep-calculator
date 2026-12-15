import { type BoxEntry, hasVersatileSkill, isMinted, mythIngredientsOf, picksIngredients, versatileSkillOf } from "../core/box";

/**
 * Results worked out for the box (Rarity, Rank) kept in the browser, by a key of everything they depend on,
 * so a reload or a later visit shows them at once. Kept under keys not starting with "pscalc." (Google sync
 * leaves them alone) and saved with __RATING_VERSION__: a version of the app that works them out differently
 * starts over, one that only changes text or layout keeps them.
 */
export interface StoredResults<T> {
	has(key: string): boolean;
	/** The result, marked as recently used (the least recently used go first when there are too many). */
	get(key: string): T | undefined;
	set(key: string, value: T): void;
}

/** What an entry's results depend on, besides the settings: everything that makes it the Pokémon it is. */
export function entryResultKey(e: BoxEntry): unknown[] {
	return [
		e.pokemonName,
		e.level,
		e.skillLevel,
		e.ingredient,
		e.nature,
		e.subSkills,
		e.scaledFrom,
		e.seededFrom,
		// Only when minted, so keys of entries saved before mints existed stay the same.
		...(isMinted(e) ? ["mint"] : []),
		// Only for Mew and Darkrai, likewise.
		...(picksIngredients(e.pokemonName) ? [mythIngredientsOf(e)] : []),
		...(hasVersatileSkill(e.pokemonName) ? [versatileSkillOf(e)] : []),
	];
}

interface Saved {
	version?: string;
	entries?: unknown;
}

/** The results saved under `storageKey` (the most recent `maxStored`), loaded when first used. */
export function storedResults<T>(storageKey: string, maxStored: number): StoredResults<T> {
	let map: Map<string, T> | undefined;
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	const load = () => {
		if (!map) {
			map = new Map();
			try {
				const saved: Saved | null = JSON.parse(localStorage.getItem(storageKey) ?? "null");
				if (saved?.version === __RATING_VERSION__ && Array.isArray(saved.entries)) map = new Map(saved.entries);
			} catch {
				// Unreadable: start over.
			}
		}
		return map;
	};
	/** Saves a moment later (once for many results arriving together). */
	const saveSoon = () => {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(() => {
			try {
				const entries = [...load()].slice(-maxStored);
				localStorage.setItem(storageKey, JSON.stringify({ version: __RATING_VERSION__, entries }));
			} catch {
				// Storage full or unavailable: they stay in memory for this visit.
			}
		}, 1000);
	};
	return {
		has: (key) => load().has(key),
		get: (key) => {
			const m = load();
			if (!m.has(key)) return undefined;
			const value = m.get(key) as T;
			m.delete(key);
			m.set(key, value);
			return value;
		},
		set: (key, value) => {
			const m = load();
			m.delete(key);
			m.set(key, value);
			saveSoon();
		},
	};
}
