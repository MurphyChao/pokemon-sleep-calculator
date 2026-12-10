/**
 * Three-way merge of the synced data: this device's (`local`) and Google Drive's (`remote`) copies against
 * the copy both started from at this device's last sync (`base`). What changed on one side only is taken
 * from that side; what changed on both is decided by the kind of data:
 *
 * - the box: per Pokémon (by id). Additions and deletions on either side are kept and edits to different
 *   Pokémon both apply; the same Pokémon changed on both sides is a {@link BoxConflict} for the user;
 * - the cooking log: per meal; a meal changed on both sides combines both, this device's value winning a field
 *   both filled (as a screenshot import does), its screenshots merged;
 * - lists of ids or icons (pinned, excluded, learned icons): per item, so additions and removals on either
 *   side all count;
 * - teams: per recipe, this device winning one both changed;
 * - anything else (settings, the box's sort and filters…): this device's value when both changed.
 */
import type { SyncData } from "./sync";

const boxKey = "pscalc.box.v1";
const cookingLogKey = "pscalc.cookingLog.v1";
const listKeys = new Set(["pscalc.pinned", "pscalc.energy.pinned", "pscalc.energy.excluded", "pscalc.learnedIcons"]);
const mapKeys = new Set(["pscalc.teams"]);

type Entry = { id: string } & Record<string, unknown>;

/** The same Pokémon changed on both sides since the last sync; `undefined` = deleted on that side. */
export interface BoxConflict {
	id: string;
	local?: Entry;
	remote?: Entry;
}

export interface MergeResult {
	/** The merged data; each conflicting Pokémon as this device has it, until resolved. */
	data: SyncData;
	conflicts: BoxConflict[];
}

/** JSON with object keys sorted, so equal values compare equal whatever order their keys were written in. */
export function canonical(value: unknown): string {
	return JSON.stringify(value, (_, v) =>
		v && typeof v === "object" && !Array.isArray(v)
			? Object.fromEntries(Object.keys(v as object)
					.sort()
					.map((k) => [k, (v as Record<string, unknown>)[k]]))
			: v,
	);
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

function parse(raw: string | undefined): unknown {
	if (raw === undefined) return undefined;
	try {
		return JSON.parse(raw);
	} catch {
		return undefined;
	}
}

/** One side's value where only that side changed; `undefined` when both changed differently. */
function oneSided<T>(base: T | undefined, local: T | undefined, remote: T | undefined): { value: T | undefined } | undefined {
	if (same(local, remote)) return { value: local };
	if (same(local, base)) return { value: remote };
	if (same(remote, base)) return { value: local };
	return undefined;
}

function mergeBox(base: Entry[], local: Entry[], remote: Entry[]): { value: Entry[]; conflicts: BoxConflict[] } {
	const byId = (list: Entry[]) => new Map(list.map((e) => [e.id, e]));
	const [b, l, r] = [byId(base), byId(local), byId(remote)];
	// This device's order, then what was added elsewhere in that copy's order.
	const ids = [...l.keys(), ...[...r.keys()].filter((id) => !l.has(id))];
	const value: Entry[] = [];
	const conflicts: BoxConflict[] = [];
	for (const id of ids) {
		const taken = oneSided(b.get(id), l.get(id), r.get(id));
		if (taken) {
			if (taken.value) value.push(taken.value);
			continue;
		}
		conflicts.push({ id, local: l.get(id), remote: r.get(id) });
		const kept = l.get(id);
		if (kept) value.push(kept);
	}
	return { value, conflicts };
}

type Meal = Record<string, unknown> & { shots?: string[] };

/** A meal changed on both sides: both sides' fields, this device's winning, screenshots from both. */
function combineMeals(local: Meal, remote: Meal): Meal {
	const defined = (m: Meal) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined));
	const shots = [...new Set([...(remote.shots ?? []), ...(local.shots ?? [])])];
	return { ...defined(remote), ...defined(local), ...(shots.length && { shots }) };
}

/** Per key of an object; `both` decides a key changed on both sides. */
function mergeMap<T>(
	base: Record<string, T>,
	local: Record<string, T>,
	remote: Record<string, T>,
	both: (local: T | undefined, remote: T | undefined) => T | undefined,
): Record<string, T> {
	const out: Record<string, T> = {};
	for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
		const taken = oneSided(base[key], local[key], remote[key]);
		const value = taken ? taken.value : both(local[key], remote[key]);
		if (value !== undefined) out[key] = value;
	}
	return out;
}

/** Per item, as a set: items added on either side are in, items removed on either side are out. */
function mergeList(base: unknown[], local: unknown[], remote: unknown[]): unknown[] {
	const keys = (list: unknown[]) => new Set(list.map(canonical));
	const [b, r] = [keys(base), keys(remote)];
	const l = keys(local);
	const kept = local.filter((item) => r.has(canonical(item)) || !b.has(canonical(item)));
	const added = remote.filter((item) => !l.has(canonical(item)) && !b.has(canonical(item)));
	return [...kept, ...added];
}

const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** One key changed on both sides; `undefined` removes it. */
function mergeKey(key: string, baseRaw: string | undefined, localRaw: string | undefined, remoteRaw: string | undefined) {
	const [base, local, remote] = [parse(baseRaw), parse(localRaw), parse(remoteRaw)];
	const json = (v: unknown) => (v === undefined ? undefined : JSON.stringify(v));
	if (key === boxKey && isList(local) && isList(remote)) {
		const merged = mergeBox((isList(base) ? base : []) as Entry[], local as Entry[], remote as Entry[]);
		return { raw: json(merged.value), conflicts: merged.conflicts };
	}
	if (key === cookingLogKey && isMap(local) && isMap(remote)) {
		const merged = mergeMap((isMap(base) ? base : {}) as Record<string, Meal>, local as Record<string, Meal>, remote as Record<string, Meal>, (l, r) =>
			l && r ? combineMeals(l, r) : (l ?? r),
		);
		return { raw: json(merged), conflicts: [] };
	}
	if (listKeys.has(key) && isList(local) && isList(remote)) {
		return { raw: json(mergeList(isList(base) ? base : [], local, remote)), conflicts: [] };
	}
	if (mapKeys.has(key) && isMap(local) && isMap(remote)) {
		return { raw: json(mergeMap(isMap(base) ? base : {}, local, remote, (l, r) => l ?? r)), conflicts: [] };
	}
	// A setting: this device's, unless it has none.
	return { raw: localRaw ?? remoteRaw, conflicts: [] };
}

export function mergeData(base: SyncData, local: SyncData, remote: SyncData): MergeResult {
	const data: SyncData = {};
	const conflicts: BoxConflict[] = [];
	for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
		const [b, l, r] = [base[key], local[key], remote[key]];
		let raw: string | undefined;
		if (l === r || l === b) raw = r;
		else if (r === b) raw = l;
		// The same values, written with keys in another order: no change.
		else if (same(parse(l), parse(r))) raw = l;
		else if (same(parse(l), parse(b))) raw = r;
		else if (same(parse(r), parse(b))) raw = l;
		else {
			const merged = mergeKey(key, b, l, r);
			raw = merged.raw;
			conflicts.push(...merged.conflicts);
		}
		if (raw !== undefined) data[key] = raw;
	}
	return { data, conflicts };
}

/** The merged data with each conflicting Pokémon as the user chose: this device's copy or the other one. */
export function resolveBoxConflicts(
	data: SyncData,
	conflicts: BoxConflict[],
	choices: Record<string, "local" | "remote">,
): SyncData {
	const box = (parse(data[boxKey]) ?? []) as Entry[];
	let out = [...box];
	for (const c of conflicts) {
		if (choices[c.id] !== "remote") continue;
		const at = out.findIndex((e) => e.id === c.id);
		if (!c.remote) out = out.filter((e) => e.id !== c.id);
		else if (at >= 0) out[at] = c.remote;
		else out.push(c.remote);
	}
	return { ...data, [boxKey]: JSON.stringify(out) };
}
