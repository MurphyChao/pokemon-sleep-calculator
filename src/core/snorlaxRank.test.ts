import { expect, test } from "vitest";
import { fieldOfFavorites, snorlaxRank } from "./snorlaxRank";

test("the island setting names a field: fixed favorites by their berries, chosen ones Greengrass, none or all no field", () => {
	expect(fieldOfFavorites(["poison", "bug", "dragon"])).toBe(6);
	expect(fieldOfFavorites(["fairy", "water", "flying"])).toBe(1);
	expect(fieldOfFavorites(["fire", "water", "grass"])).toBe(0);
	expect(fieldOfFavorites("none")).toBeUndefined();
	expect(fieldOfFavorites("all")).toBeUndefined();
});

test("Snorlax's rank: Basic 1–5, Great, Ultra, then Master 1–20, by the field's rank table", () => {
	// Greengrass Isle: Basic 2 from 3,118, Ultra 1 from 79,197, Master 1 from 187,832, Master 20 from 3,245,795.
	expect(snorlaxRank(0, 0)).toEqual({ type: "basic", number: 1, next: 3118 });
	expect(snorlaxRank(0, 3118)).toEqual({ type: "basic", number: 2, next: 7171 });
	expect(snorlaxRank(0, 100000)).toMatchObject({ type: "ultra", number: 2 });
	expect(snorlaxRank(0, 187832)).toEqual({ type: "master", number: 1, next: 220177 });
	expect(snorlaxRank(0, 187831)).toMatchObject({ type: "ultra", number: 5 });
	expect(snorlaxRank(0, 3245795)).toMatchObject({ type: "master", number: 20 });
	expect(snorlaxRank(0, 9e6)).toEqual({ type: "master", number: 20, next: undefined });
	// Amber Canyon asks far more: Master 1 from 1,325,740.
	expect(snorlaxRank(6, 1325740)).toMatchObject({ type: "master", number: 1 });
	expect(snorlaxRank(6, 1325739)).toMatchObject({ type: "ultra", number: 5 });
});
