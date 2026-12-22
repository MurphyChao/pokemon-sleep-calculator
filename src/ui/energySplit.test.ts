import { expect, test } from "vitest";
import type { BoxEntry } from "../core/box";
import { computeEnergyTab, type EnergyTabInput, plainEnergyTabResult } from "../core/energyTab";
import { recipes } from "../core/recipes";
import { defaultStrengthOptions, defaultYieldOptions } from "../core/yield";
import type { ComputePool } from "./computePool";
import { type ComputeTask, runComputeTask } from "./computeTasks";
import { runEnergyTab } from "./energySplit";

const e = (id: string, pokemonName: string, extra: Partial<BoxEntry> = {}): BoxEntry => ({
	id,
	pokemonName,
	level: 50,
	skillLevel: 3,
	ingredient: "ABB",
	nature: "Serious",
	subSkills: {},
	...extra,
});
const box = [
	e("a", "Sandslash", { ingredient: "ABC" }),
	e("b", "Crustle"),
	e("c", "Dedenne"),
	e("d", "Sceptile"),
	e("f", "Gardevoir"),
	e("g", "Meowscarada"),
	e("h", "Chansey", { subSkills: { lv10: "Helping Bonus" } }),
	e("i", "Raichu", { skillLevel: 6 }),
];

/** A pool of `size` workers that runs each task on a later tick, as sent between threads (structured clone). */
function fakePool(size: number) {
	const tasks: ComputeTask[] = [];
	const cancelled: ComputeTask[] = [];
	const pool: ComputePool = {
		size,
		run: ((task: ComputeTask) => {
			tasks.push(task);
			let stop = false;
			const promise = new Promise((resolve) =>
				setTimeout(() => !stop && resolve(structuredClone(runComputeTask(structuredClone(task)))), 0),
			);
			return {
				promise,
				cancel: () => {
					stop = true;
					cancelled.push(task);
				},
			};
		}) as ComputePool["run"],
	};
	return { pool, tasks, cancelled };
}

test("shared out across the workers, the energy tab's results are the same as worked out in one task", async () => {
	for (const options of [defaultYieldOptions, { ...defaultYieldOptions, energy: "simulated" as const, sleepScore: 90 }]) {
		for (const pinned of [[], ["c"]]) {
			const input: EnergyTabInput = {
				box,
				options,
				strength: defaultStrengthOptions,
				recipe: recipes[3],
				recipeLevel: 30,
				dishMultiplier: 1,
				pinned,
				excluded: ["g"],
			};
			const { pool, tasks } = fakePool(3);
			const split = await runEnergyTab(pool, input).promise;
			expect(split).toEqual(structuredClone(plainEnergyTabResult(computeEnergyTab(input))));
			// The best team, a part for each worker, the swap card.
			expect(tasks.map((t) => t.kind)).toEqual(["energyTeams", "energyTeams", "energyTeams", "energyTeams", "energySwap"]);
		}
	}
});

test("the best team is given as soon as it's known; with one worker, the rest is one more task", async () => {
	const input: EnergyTabInput = {
		box,
		options: defaultYieldOptions,
		strength: defaultStrengthOptions,
		recipe: recipes[3],
		recipeLevel: 30,
		dishMultiplier: 1,
		pinned: [],
		excluded: [],
	};
	const { pool, tasks } = fakePool(1);
	const early: string[][] = [];
	const job = runEnergyTab(pool, input, (best) => early.push([...best.ids, `tasks so far: ${tasks.length}`]));
	const result = await job.promise;
	expect(early).toEqual([[...result.analysis.best.ids, "tasks so far: 1"]]);
	expect(tasks.map((t) => t.kind)).toEqual(["energyTeams", "energyTeams", "energySwap"]);
	expect(structuredClone(result)).toEqual(structuredClone(plainEnergyTabResult(computeEnergyTab(input))));
});

test("a pool that doesn't say its size gets the energy tab as one task", async () => {
	const input: EnergyTabInput = {
		box,
		options: defaultYieldOptions,
		strength: defaultStrengthOptions,
		recipe: recipes[3],
		recipeLevel: 30,
		dishMultiplier: 1,
		pinned: [],
		excluded: [],
	};
	const { pool, tasks } = fakePool(1);
	delete pool.size;
	await runEnergyTab(pool, input).promise;
	expect(tasks.map((t) => t.kind)).toEqual(["energyTab"]);
});

test("cancelled, the parts not yet started are dropped and nothing more is sent", async () => {
	const input: EnergyTabInput = {
		box,
		options: defaultYieldOptions,
		strength: defaultStrengthOptions,
		recipe: recipes[3],
		recipeLevel: 30,
		dishMultiplier: 1,
		pinned: [],
		excluded: [],
	};
	const { pool, tasks, cancelled } = fakePool(3);
	const job = runEnergyTab(pool, input);
	let settled = false;
	job.promise.then(() => (settled = true));
	job.cancel();
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(tasks).toHaveLength(1);
	expect(cancelled).toHaveLength(1);
	expect(settled).toBe(false);
});
