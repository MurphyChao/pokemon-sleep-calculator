import { bestOnlyAnalysis, type EnergyAnalysis, type EnergyTabInput, type SwapResult } from "../core/energyTab";
import { computePool, type Job } from "./computePool";
import { runEnergyTab } from "./energySplit";
import { loadSavedEnergy, saveEnergy } from "./energyStore";

/**
 * Recent energy solver results, by {@link energyTabKey}: worked out by the web workers (ahead, by
 * useEnergyWarmup, or when the tab asks) or by the page where there are none, so revisiting the tab, or going
 * back to a dish or setting used a moment ago, shows them at once. The workers' results are also saved in the
 * browser across visits (energyStore.ts).
 */
interface Entry {
	analysis: EnergyAnalysis;
	/** The swap card's default pair, once worked out. */
	swap?: SwapResult;
}

const maxEntries = 12;
const entries = new Map<string, Entry>();

export function cachedEnergy(key: string): Entry | undefined {
	const entry = entries.get(key);
	if (entry) {
		// Most recently used last.
		entries.delete(key);
		entries.set(key, entry);
	}
	return entry;
}

export function cacheEnergy(key: string, entry: Entry) {
	entries.delete(key);
	entries.set(key, entry);
	while (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
}

/** Adds the swap card's default result to a cached entry. */
export function cacheEnergySwap(key: string, swap: SwapResult) {
	const entry = entries.get(key);
	if (entry) entry.swap = swap;
}

export function clearEnergyCache() {
	entries.clear();
	inflight.clear();
}

/** A request for a result, shared by everyone asking for the same key; dropped once none of them want it. */
interface Inflight {
	promise: Promise<Entry>;
	users: number;
	job?: Job<unknown>;
	cancelled: boolean;
	/** The best team, once known and before the rest is. */
	bestOnly?: EnergyAnalysis;
	/** Callers waiting for it. */
	onBest: Set<(analysis: EnergyAnalysis) => void>;
}
const inflight = new Map<string, Inflight>();

export interface EnergyRequest {
	promise: Promise<Entry>;
	/** No longer wanted by this caller; the work stops a moment after the last caller lets go. */
	release(): void;
}

/**
 * The result for `key`: from memory, else saved in the browser, else worked out by a web worker (then kept in
 * memory and saved). Undefined where there are no web workers (the page works it out itself). The promise
 * never settles if everyone lets go first. While it's worked out, `onBest` gets the best team alone
 * ({@link bestOnlyAnalysis}) as soon as it's known (at once if it is already).
 */
export function requestEnergy(
	key: string,
	input: EnergyTabInput,
	onBest?: (analysis: EnergyAnalysis) => void,
): EnergyRequest | undefined {
	const pool = computePool();
	if (!pool) return undefined;
	const hit = cachedEnergy(key);
	if (hit) return { promise: Promise.resolve(hit), release: () => {} };
	let req = inflight.get(key);
	if (!req) {
		const r: Inflight = {
			promise: undefined as unknown as Promise<Entry>,
			users: 0,
			cancelled: false,
			onBest: new Set(),
		};
		r.promise = (async () => {
			const saved = await loadSavedEnergy(key);
			if (saved) return saved;
			if (r.cancelled) return new Promise<never>(() => {});
			const job = runEnergyTab(pool, input, (best) => {
				const analysis = bestOnlyAnalysis(best);
				r.bestOnly = analysis;
				for (const f of r.onBest) f(analysis);
			});
			r.job = job;
			const result = await job.promise;
			void saveEnergy(key, result);
			return result;
		})().then((result) => {
			if (!cachedEnergy(key)) cacheEnergy(key, result);
			if (inflight.get(key) === r) inflight.delete(key);
			return cachedEnergy(key) as Entry;
		}, (error: unknown) => {
			// Failed: the next request tries again.
			if (inflight.get(key) === r) inflight.delete(key);
			throw error;
		});
		inflight.set(key, r);
		req = r;
	}
	const r = req;
	r.users++;
	if (onBest) {
		r.onBest.add(onBest);
		if (r.bestOnly) onBest(r.bestOnly);
	}
	let released = false;
	return {
		promise: r.promise,
		release: () => {
			if (released) return;
			released = true;
			r.users--;
			if (onBest) r.onBest.delete(onBest);
			// Later, so a hand-over in the same render (the warm-up letting go as the tab opens) keeps the work.
			setTimeout(() => {
				if (r.users > 0 || inflight.get(key) !== r) return;
				r.cancelled = true;
				r.job?.cancel();
				inflight.delete(key);
			}, 0);
		},
	};
}
