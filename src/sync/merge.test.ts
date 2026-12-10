import { describe, expect, it } from "vitest";
import { canonical, mergeData, resolveBoxConflicts } from "./merge";

const j = (v: unknown) => JSON.stringify(v);
const parsed = (data: Record<string, string>) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.parse(v)]));

describe("mergeData", () => {
	it("takes each side's own changes, and this device's setting when both changed it", () => {
		const base = { "pscalc.a": j(1), "pscalc.b": j(1), "pscalc.c": j(1), "pscalc.gone": j(1) };
		const local = { "pscalc.a": j(2), "pscalc.b": j(1), "pscalc.c": j(3), "pscalc.new": j("here") };
		const remote = { "pscalc.a": j(1), "pscalc.b": j(5), "pscalc.c": j(4), "pscalc.gone": j(1), "pscalc.there": j(true) };
		const { data, conflicts } = mergeData(base, local, remote);
		expect(conflicts).toEqual([]);
		// "gone" was deleted here and untouched there: stays deleted.
		expect(parsed(data)).toEqual({ "pscalc.a": 2, "pscalc.b": 5, "pscalc.c": 3, "pscalc.new": "here", "pscalc.there": true });
	});

	it("doesn't count the same value written with its keys in another order as a change", () => {
		const base = { "pscalc.yieldOptions": j({ a: 1, b: 2 }) };
		const local = { "pscalc.yieldOptions": j({ b: 2, a: 1 }) };
		const remote = { "pscalc.yieldOptions": j({ a: 1, b: 3 }) };
		expect(parsed(mergeData(base, local, remote).data)).toEqual({ "pscalc.yieldOptions": { a: 1, b: 3 } });
		expect(canonical({ b: [{ d: 1, c: 2 }], a: 1 })).toBe('{"a":1,"b":[{"c":2,"d":1}]}');
	});

	it("merges the box per Pokémon: additions, deletions and edits to different Pokémon", () => {
		const p = (id: string, level = 10) => ({ id, pokemonName: id, level });
		const base = { "pscalc.box.v1": j([p("a"), p("b"), p("c"), p("d")]) };
		// Here: a edited, b deleted, x added. There: c edited, d deleted, y added.
		const local = { "pscalc.box.v1": j([p("a", 20), p("c"), p("d"), p("x")]) };
		const remote = { "pscalc.box.v1": j([p("a"), p("b"), p("c", 30), p("y")]) };
		const { data, conflicts } = mergeData(base, local, remote);
		expect(conflicts).toEqual([]);
		expect(JSON.parse(data["pscalc.box.v1"])).toEqual([p("a", 20), p("c", 30), p("x"), p("y")]);
	});

	it("reports the same Pokémon changed on both sides, or edited on one and deleted on the other", () => {
		const p = (id: string, level = 10) => ({ id, pokemonName: id, level });
		const base = { "pscalc.box.v1": j([p("a"), p("b")]) };
		const local = { "pscalc.box.v1": j([p("a", 20), p("b", 15)]) };
		const remote = { "pscalc.box.v1": j([p("a", 25)]) };
		const { data, conflicts } = mergeData(base, local, remote);
		expect(conflicts).toEqual([
			{ id: "a", local: p("a", 20), remote: p("a", 25) },
			{ id: "b", local: p("b", 15), remote: undefined },
		]);
		// Until resolved, this device's copies.
		expect(JSON.parse(data["pscalc.box.v1"])).toEqual([p("a", 20), p("b", 15)]);
		const resolved = resolveBoxConflicts(data, conflicts, { a: "remote", b: "remote" });
		expect(JSON.parse(resolved["pscalc.box.v1"])).toEqual([p("a", 25)]);
	});

	it("merges the cooking log per meal: both sides' meals, deletions kept, a meal filled on both combined", () => {
		const meal = (day: string, extra: object = {}) => ({ day, meal: 1, ...extra });
		const base = { "pscalc.cookingLog.v1": j({ "d1/1": meal("d1"), "d2/1": meal("d2") }) };
		const local = {
			"pscalc.cookingLog.v1": j({ "d1/1": meal("d1", { energy: 100, shots: ["s1"] }), "d3/1": meal("d3") }),
		};
		const remote = {
			"pscalc.cookingLog.v1": j({ "d1/1": meal("d1", { recipeId: "r", energy: 90, shots: ["s2"] }), "d2/1": meal("d2"), "d4/1": meal("d4") }),
		};
		const log = JSON.parse(mergeData(base, local, remote).data["pscalc.cookingLog.v1"]);
		// d2 deleted here and untouched there: gone. d1 filled on both: combined, this device's energy.
		expect(log).toEqual({
			"d1/1": { day: "d1", meal: 1, recipeId: "r", energy: 100, shots: ["s2", "s1"] },
			"d3/1": meal("d3"),
			"d4/1": meal("d4"),
		});
	});

	it("merges lists of ids per item and teams per recipe", () => {
		const base = { "pscalc.pinned": j(["a", "b"]), "pscalc.teams": j({ r1: ["a"], r2: ["b"] }) };
		const local = { "pscalc.pinned": j(["a", "c"]), "pscalc.teams": j({ r1: ["a", "c"], r2: ["b"] }) };
		const remote = { "pscalc.pinned": j(["b", "d"]), "pscalc.teams": j({ r1: ["a", "d"], r2: ["b"], r3: ["d"] }) };
		const data = parsed(mergeData(base, local, remote).data);
		expect(data["pscalc.pinned"]).toEqual(["c", "d"]);
		// r1 changed on both: this device's team.
		expect(data["pscalc.teams"]).toEqual({ r1: ["a", "c"], r2: ["b"], r3: ["d"] });
	});
});
