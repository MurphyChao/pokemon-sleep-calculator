import type { BoxEntry } from "../core/box";
import type { BestTeam } from "../core/energy";
import {
	computeEnergySwap,
	computeEnergyTab,
	computeEnergyTeams,
	type EnergyAnalysis,
	type EnergyTabInput,
	type EnergyTabResult,
	plainEnergyTabResult,
	type SwapResult,
	type TeamJob,
} from "../core/energyTab";
import { buildRankTable, type RankJobMessage, type RankTable, rankJobOfMessage } from "../core/rank";
import { type Rating, rateEntry } from "../core/rating";
import type { StrengthOptions, YieldOptions } from "../core/yield";

/** The slow calculations, as run by the web workers (compute.worker.ts) or, without them, on the page. */
export type ComputeTask =
	| { kind: "rate"; entry: BoxEntry; options: YieldOptions; strength: StrengthOptions }
	| { kind: "rankTable"; job: RankJobMessage; options: YieldOptions; strength: StrengthOptions }
	| { kind: "energyTab"; input: EnergyTabInput }
	/** Part of the energy tab: the best team for each job (see energySplit.ts). */
	| { kind: "energyTeams"; input: EnergyTabInput; jobs: TeamJob[] }
	/** The energy tab's swap card, once its analysis is put together. */
	| { kind: "energySwap"; input: EnergyTabInput; analysis: EnergyAnalysis };

export type ComputeResult<T extends ComputeTask> = T extends { kind: "rate" }
	? Rating | null
	: T extends { kind: "energyTab" }
		? EnergyTabResult
		: T extends { kind: "energyTeams" }
			? BestTeam[]
			: T extends { kind: "energySwap" }
				? SwapResult
				: RankTable;

/** Runs a task. A Pokémon that can't be rated gets null; a rank table that can't be built throws. */
export function runComputeTask(task: ComputeTask): Rating | RankTable | EnergyTabResult | BestTeam[] | SwapResult | null {
	// The energy tab's results without functions, which can't be sent back from a worker.
	if (task.kind === "energyTab") return plainEnergyTabResult(computeEnergyTab(task.input));
	if (task.kind === "energyTeams") return plainEnergyTabResult(computeEnergyTeams(task.input, task.jobs));
	if (task.kind === "energySwap") return plainEnergyTabResult(computeEnergySwap(task.input, task.analysis));
	if (task.kind === "rate") {
		try {
			return rateEntry(task.entry, task.options, task.strength);
		} catch {
			return null;
		}
	}
	return buildRankTable(rankJobOfMessage(task.job), task.options, task.strength);
}
