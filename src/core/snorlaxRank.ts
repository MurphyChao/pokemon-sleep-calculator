import fields, { getFavoriteBerries } from "../vendor/pokesleep-tool/data/fields";
import type { StrengthOptions } from "./yield";

export type SnorlaxRankType = "basic" | "great" | "ultra" | "master";

export interface SnorlaxRank {
	type: SnorlaxRankType;
	/** 1–5 (Basic to Ultra) or 1–20 (Master). */
	number: number;
	/** Snorlax strength the next rank needs, or undefined at the top rank. */
	next: number | undefined;
}

/**
 * The research field the island setting names: an Expert Mode island (7, 8) as set, an island with fixed favorites
 * (1–6) by its berries, Greengrass Isle (0) when the three are chosen. Undefined with no favorites or all berries,
 * which name no field.
 */
export function fieldOf(strength: Pick<StrengthOptions, "favorites" | "expert">): number | undefined {
	const favorites = strength.favorites;
	if (!Array.isArray(favorites)) return undefined;
	if (strength.expert) return strength.expert.field;
	for (let index = 1; index <= 6; index++) {
		const types = getFavoriteBerries(index);
		if (types.length === favorites.length && types.every((t) => favorites.includes(t))) return index;
	}
	return 0;
}

/**
 * Snorlax's rank on `field` with `strength` (its strength builds up over the week, Monday to Sunday). The rank table
 * runs Basic 1–5, Great 1–5, Ultra 1–5, then Master 1–20 (pokesleep-tool's field data).
 */
export function snorlaxRank(field: number, strength: number): SnorlaxRank {
	// pokesleep-tool appends a sentinel above every reachable strength.
	const ranks = fields[field].ranks.slice(0, -1);
	let i = 0;
	while (i + 1 < ranks.length && strength >= ranks[i + 1]) i++;
	const types: SnorlaxRankType[] = ["basic", "great", "ultra"];
	return {
		type: i < 15 ? types[Math.floor(i / 5)] : "master",
		number: i < 15 ? (i % 5) + 1 : i - 14,
		next: ranks[i + 1],
	};
}

/** Days Snorlax's strength builds up for: Monday to Sunday. */
export const daysPerWeek = 7;
