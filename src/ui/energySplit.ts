import type { BestTeam } from "../core/energy";
import { alternativeJobs, assembleAnalysis, type EnergyTabInput, type EnergyTabResult } from "../core/energyTab";
import type { ComputePool, Job } from "./computePool";
import type { ComputeTask } from "./computeTasks";

/**
 * The energy tab's results worked out by the pool's web workers at the same time: the best team first, then the
 * best team without each member and with each bench Pokémon (most of the work) shared out across the workers,
 * then the swap card. The same result as one "energyTab" task (which a pool that doesn't say its size still
 * runs). `onBest` gets the best team as soon as it's known, so the page can show it while the rest is worked
 * out. Cancelling drops what hasn't started; the promise then never settles.
 */
export function runEnergyTab(
	pool: ComputePool,
	input: EnergyTabInput,
	onBest?: (best: BestTeam) => void,
): Job<EnergyTabResult> {
	if (pool.size === undefined) return pool.run({ kind: "energyTab", input });
	const workers = Math.max(1, pool.size);
	const jobs: Job<unknown>[] = [];
	let cancelled = false;
	const run = <T>(task: ComputeTask): Promise<T> => {
		if (cancelled) return new Promise<never>(() => {});
		const job = pool.run(task);
		jobs.push(job);
		return job.promise as Promise<T>;
	};
	const promise = (async (): Promise<EnergyTabResult> => {
		const [best] = await run<BestTeam[]>({ kind: "energyTeams", input, jobs: [{ pinned: input.pinned, excluded: input.excluded }] });
		if (!cancelled) onBest?.(best);
		const alternatives = alternativeJobs(
			input.box.map((e) => e.id),
			best,
			input.pinned,
			input.excluded,
		);
		// Dealt out in turn, so each worker gets a similar mix of searches.
		const parts = Math.min(workers, alternatives.length);
		const shares = Array.from({ length: parts }, (_, p) => alternatives.filter((__, i) => i % parts === p));
		const results = await Promise.all(
			shares.map((share) =>
				run<BestTeam[]>({
					kind: "energyTeams",
					input,
					jobs: share.map(({ pinned, excluded }) => ({ pinned, excluded })),
				}),
			),
		);
		const teams = alternatives.map((_, i) => results[i % parts][Math.floor(i / parts)]);
		const analysis = assembleAnalysis(best, alternatives, teams);
		const swap = await run<EnergyTabResult["swap"]>({ kind: "energySwap", input, analysis });
		return { analysis, swap };
	})();
	return {
		promise,
		cancel: () => {
			cancelled = true;
			for (const job of jobs) job.cancel();
		},
	};
}
