import { useEffect, useId, useMemo, useState } from "react";
import {
	type RankCategory,
	type RankJob,
	type RankTable,
	type RankTables,
	rankBest,
	rankJobMessage,
	rankOptions,
	rankSettingsKey,
	rankStrengthOptions,
	rankTableSteps,
} from "../core/rank";
import type { StrengthOptions, YieldOptions } from "../core/yield";
import { computePool, type Job } from "./computePool";

/** Time spent building per slice before letting the page update. */
const sliceMs = 30;
/**
 * Built tables are kept here (not under "pscalc.", so Google sync leaves them alone), for the last few
 * settings, so switching back and forth or reloading doesn't build them again.
 */
const cacheKey = "pscalc-rank-tables";
const cacheSize = 3;
/** Tables built by code that measures ranks differently are dropped (see __RATING_VERSION__). */
const cacheVersion = __RATING_VERSION__;

/**
 * The shipped tables, one file per level judged at (the app's default settings otherwise), each loaded only when
 * its level is chosen; by settings key.
 */
const shippedTables = new Map<string, () => Promise<{ default: unknown }>>([
	[rankSettingsKey({ ...rankOptions, ratingLevel: 60 }, rankStrengthOptions), () => import("../data/rank-tables-60.json")],
	[rankSettingsKey({ ...rankOptions, ratingLevel: 70 }, rankStrengthOptions), () => import("../data/rank-tables-70.json")],
	[rankSettingsKey({ ...rankOptions, ratingLevel: 80 }, rankStrengthOptions), () => import("../data/rank-tables-80.json")],
]);

interface Built {
	/** Each category's best species; undefined until found (or for the shipped tables, which have them all). */
	best?: Map<RankCategory, RankJob>;
	categories: Record<RankCategory, RankTable>;
}
/** What's been built or loaded this visit, by settings key. */
const memory = new Map<string, Built>();
/**
 * Tables being built by the web workers, by settings key and category, with the hook that asked (the app has
 * one per level judged at, so each only drops its own when its settings change, not another level's).
 */
const inflight = new Map<string, { key: string; owner: string; job: Job<RankTable> }>();

interface CachedTables {
	version: string;
	key: string;
	categories: Record<RankCategory, RankTable>;
}

function readCache(): CachedTables[] {
	try {
		const list = JSON.parse(localStorage.getItem(cacheKey) ?? "[]");
		return Array.isArray(list) ? list.filter((c) => c?.version === cacheVersion && c.categories) : [];
	} catch {
		return [];
	}
}

function writeCache(key: string, categories: Record<RankCategory, RankTable>) {
	try {
		const list = [{ version: cacheVersion, key, categories }, ...readCache().filter((c) => c.key !== key)].slice(0, cacheSize);
		localStorage.setItem(cacheKey, JSON.stringify(list));
	} catch {
		// Storage full or unavailable: the tables stay in memory for this visit.
	}
}

function builtFor(key: string): Built {
	let built = memory.get(key);
	if (!built) {
		built = { categories: shippedTables.has(key) ? {} : (readCache().find((c) => c.key === key)?.categories ?? {}) };
		memory.set(key, built);
	}
	return built;
}

export interface RankTablesState {
	/** The tables built so far. */
	tables: RankTables;
	/** Categories asked for that are still being built (their Pokémon show "Rank…"). */
	pending: Set<RankCategory>;
}

/**
 * The rank's tables for these settings, for the categories asked for (those the box's Pokémon are ranked in).
 * For the app's defaults, all of them come shipped for each level judged at (60, 70, 80), the chosen level's
 * loaded separately so they don't hold up the page.
 * Otherwise each category is built in the browser the first time it's needed (finding the best species is
 * quick; rolling it is the slow part), in web workers in parallel (see computePool.ts) or, where there are
 * none, on the page a slice at a time, and cached. Undefined until the shipped tables load.
 */
export function useRankTables(
	options: YieldOptions,
	strength: StrengthOptions,
	needed: RankCategory[],
): RankTablesState | undefined {
	const key = rankSettingsKey(options, strength);
	// In the order asked for (the box's), so the first rows get their ranks first.
	const neededKey = [...new Set(needed)].join("\n");
	const [, setTick] = useState(0);
	const owner = useId();
	const built = builtFor(key);
	const shipped = shippedTables.get(key);

	useEffect(() => {
		let cancelled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const refresh = () => setTick((n) => n + 1);
		if (shipped) {
			// Nothing asked for (a level not in use): not even downloaded.
			if (Object.keys(built.categories).length > 0 || !neededKey) return;
			shipped().then((m) => {
				if (cancelled) return;
				built.categories = (m.default as RankTables).categories;
				refresh();
			});
			return () => {
				cancelled = true;
			};
		}
		const pool = computePool();
		/** Drops this hook's tables still being built, except those for `keep` (its current settings). */
		const dropOwn = (keep?: string) => {
			for (const [id, entry] of inflight) {
				if (entry.owner === owner && entry.key !== keep) {
					entry.job.cancel();
					inflight.delete(id);
				}
			}
		};
		if (!neededKey) {
			// Nothing asked for (a level not in use): nothing built, and what this hook was building is dropped.
			dropOwn();
			return;
		}
		if (!built.best) {
			built.best = rankBest(options, strength);
			refresh();
		}
		const best = built.best;
		const todo = neededKey
			.split("\n")
			.filter((c) => best.has(c) && !built.categories[c])
			.map((c) => best.get(c) as RankJob);
		const finish = (category: RankCategory, table: RankTable) => {
			built.categories = { ...built.categories, [category]: table };
			writeCache(key, built.categories);
		};
		if (pool) {
			// Each table on the least busy worker, in parallel; this hook's ones for other settings are dropped.
			dropOwn(key);
			for (const rankJob of todo) {
				const id = `${key}\n${rankJob.category}`;
				if (inflight.has(id)) continue;
				const job = pool.run({ kind: "rankTable", job: rankJobMessage(rankJob), options, strength });
				inflight.set(id, { key, owner, job });
				job.promise.then(
					(table) => {
						inflight.delete(id);
						finish(rankJob.category, table);
						refresh();
					},
					() => inflight.delete(id),
				);
			}
			return;
		}
		if (todo.length === 0) return;
		let steps = rankTableSteps(todo[0], options, strength);
		const step = () => {
			const start = performance.now();
			while (performance.now() - start < sliceMs) {
				const next = steps.next();
				if (!next.done) continue;
				const job = todo.shift() as RankJob;
				finish(job.category, next.value);
				refresh();
				if (todo.length === 0) return;
				steps = rankTableSteps(todo[0], options, strength);
			}
			timer = setTimeout(step, 0);
		};
		timer = setTimeout(step, 0);
		return () => clearTimeout(timer);
	}, [key, neededKey]);

	const pendingKey = neededKey
		.split("\n")
		.filter((c) => c && !shipped && !built.categories[c] && (built.best ? built.best.has(c) : true))
		.join("\n");
	const categories = built.categories;
	const state = useMemo(
		() => ({
			tables: { note: shipped ? "Shipped" : "Built in the browser for these settings", categories },
			pending: new Set(pendingKey ? pendingKey.split("\n") : []),
		}),
		[categories, pendingKey, shipped],
	);
	return shipped && Object.keys(categories).length === 0 ? undefined : state;
}
