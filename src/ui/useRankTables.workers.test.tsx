// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { buildRankTable, rankJobOfMessage } from "../core/rank";
import { defaultStrengthOptions, defaultYieldOptions, type YieldOptions } from "../core/yield";
import type { ComputePool } from "./computePool";
import { type RankTablesState, useRankTables } from "./useRankTables";

/**
 * A worker pool like the real one: tables are built on a later tick, and a cancelled job never settles (as a
 * running one's result is ignored). Small tables, to keep the test quick.
 */
const fakePool: ComputePool = {
	run: ((task: { kind: string; job: Parameters<typeof rankJobOfMessage>[0]; options: YieldOptions }) => {
		let cancelled = false;
		const promise = new Promise((resolve) => {
			setTimeout(() => {
				if (!cancelled) resolve(buildRankTable(rankJobOfMessage(task.job), task.options, defaultStrengthOptions, 50));
			}, 0);
		});
		return { promise, cancel: () => (cancelled = true) };
	}) as unknown as ComputePool["run"],
} as ComputePool;

vi.mock("./computePool", () => ({ computePool: () => fakePool }));

afterEach(() => {
	cleanup();
	localStorage.clear();
});

test("each level's tables get built alongside the others' (Best uses all three), and an unused level builds none", async () => {
	// Not the shipped settings (inventory limit off), so the tables are built.
	const options = (ratingLevel: 60 | 70 | 80): YieldOptions => ({ ...defaultYieldOptions, inventoryLimit: false, ratingLevel });
	const needed = ["strength:grass", "ingredient:milk"];
	const states: Record<number, RankTablesState | undefined> = {};
	function Levels() {
		states[60] = useRankTables(options(60), defaultStrengthOptions, needed);
		states[70] = useRankTables(options(70), defaultStrengthOptions, needed);
		states[80] = useRankTables(options(80), defaultStrengthOptions, []);
		return null;
	}
	render(<Levels />);
	for (const level of [60, 70]) {
		await waitFor(() => expect(states[level]?.pending.size).toBe(0), { timeout: 10000 });
		expect(Object.keys(states[level]?.tables.categories ?? {}).sort()).toEqual([...needed].sort());
	}
	// Lv80 isn't in use: nothing built for it.
	expect(Object.keys(states[80]?.tables.categories ?? {})).toEqual([]);
});
