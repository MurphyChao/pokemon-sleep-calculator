/**
 * Two-way sync of the app's saved data (every localStorage key starting with "pscalc.") with one
 * file in cloud storage. Independent of Google so it can be tested; see drive.ts for the real store.
 *
 * The last synced copy is remembered (as the remote file's version and the data's snapshot), so a
 * sync can tell which side changed: only this device → upload, only the remote → download, both → a
 * merge against that copy (merge.ts), uploaded and applied here. The user is asked only about a Pokémon
 * changed on both sides, or, on a device's first sync, when both it and Drive already hold a box.
 */
import type { DeviceInfo } from "./device";
import { type BoxConflict, mergeData } from "./merge";

/** Saved values: localStorage key → raw JSON string. */
export type SyncData = Record<string, string>;

export interface RemoteFile {
	id: string;
	/** Changes whenever the file's content changes. */
	version: string;
}

export interface RemoteStore {
	find(): Promise<RemoteFile | undefined>;
	download(id: string): Promise<string>;
	create(content: string): Promise<RemoteFile>;
	update(id: string, content: string): Promise<RemoteFile>;
}

/** What the last successful sync left behind (stored on this device, outside the synced keys). */
export interface SyncMeta {
	fileId: string;
	version: string;
	snapshot: string;
	syncedAt: number;
}

export type SyncResult =
	| { kind: "upToDate" | "uploaded"; meta: SyncMeta }
	/** `remote` replaces this device's data: Drive's copy, or both sides merged (also uploaded). */
	| { kind: "downloaded" | "merged"; meta: SyncMeta; remote: SyncData }
	/** A first sync with a box on both sides: keep one copy. */
	| { kind: "conflict"; remote: SyncData; remoteFile: RemoteFile; remoteSavedAt?: number; remoteDevice?: DeviceInfo }
	/**
	 * The same Pokémon changed on both sides: `merged` is everything else merged, with those Pokémon as this
	 * device has them, until the user picks (resolveBoxConflicts, then forceUpload). `base` and `remote` let the
	 * caller merge again with whatever changed here meanwhile.
	 */
	| {
			kind: "boxConflict";
			merged: SyncData;
			conflicts: BoxConflict[];
			base: SyncData;
			remote: SyncData;
			remoteFile: RemoteFile;
			remoteSavedAt?: number;
			remoteDevice?: DeviceInfo;
	  };

interface FileContent {
	app: "pokemon-sleep-calculator";
	format: 1;
	savedAt: number;
	/** The device that saved it, if known. */
	device?: DeviceInfo;
	/** Parsed values, so the file is readable. */
	data: Record<string, unknown>;
}

/** Canonical string for comparing data sets. */
export function snapshot(data: SyncData): string {
	return JSON.stringify(Object.keys(data).sort().map((k) => [k, data[k]]));
}

export function encode(data: SyncData, now: number, device?: DeviceInfo): string {
	const content: FileContent = {
		app: "pokemon-sleep-calculator",
		format: 1,
		savedAt: now,
		...(device && Object.keys(device).length > 0 && { device }),
		data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.parse(v)])),
	};
	return JSON.stringify(content);
}

export function decode(text: string): { data: SyncData; savedAt?: number; device?: DeviceInfo } {
	const content = JSON.parse(text) as Partial<FileContent>;
	if (content.app !== "pokemon-sleep-calculator" || content.format !== 1 || typeof content.data !== "object") {
		throw new Error("Not a sync file from this app");
	}
	const data: SyncData = {};
	for (const [k, v] of Object.entries(content.data ?? {})) data[k] = JSON.stringify(v);
	return { data, savedAt: content.savedAt, device: content.device };
}

/** The data a snapshot was made of. */
function fromSnapshot(text: string): SyncData | undefined {
	try {
		const pairs = JSON.parse(text);
		return Array.isArray(pairs) ? Object.fromEntries(pairs) : undefined;
	} catch {
		return undefined;
	}
}

/** True when the data holds nothing worth keeping over a remote copy (a new device). */
function isBlank(data: SyncData): boolean {
	const box = data["pscalc.box.v1"];
	return box === undefined || box === "[]";
}

/**
 * One sync round. Does not change local data itself: on "downloaded" the caller applies `remote`.
 * @param meta the previous sync's result, undefined if this device never synced.
 * @param device this device, written into what it uploads.
 */
export async function sync(
	store: RemoteStore,
	local: SyncData,
	meta: SyncMeta | undefined,
	now: number,
	device?: DeviceInfo,
): Promise<SyncResult> {
	const localSnapshot = snapshot(local);
	const done = (kind: "upToDate" | "uploaded", file: RemoteFile): SyncResult => ({
		kind,
		meta: { fileId: file.id, version: file.version, snapshot: localSnapshot, syncedAt: now },
	});

	const file = await store.find();
	if (!file) return done("uploaded", await store.create(encode(local, now, device)));

	const localChanged = meta?.snapshot !== localSnapshot;
	const remoteChanged = meta?.fileId !== file.id || meta.version !== file.version;
	if (!remoteChanged) {
		if (!localChanged) return done("upToDate", file);
		return done("uploaded", await store.update(file.id, encode(local, now, device)));
	}

	const { data: remote, savedAt, device: remoteDevice } = decode(await store.download(file.id));
	const remoteSnapshot = snapshot(remote);
	if (remoteSnapshot === localSnapshot) return done("upToDate", file);
	if (!localChanged || (!meta && isBlank(local))) {
		return { kind: "downloaded", meta: acceptRemote(remote, file, now), remote };
	}
	// What both copies started from: this device's last sync of this file.
	const base = meta?.fileId === file.id ? fromSnapshot(meta.snapshot) : undefined;
	if (!base) return { kind: "conflict", remote, remoteFile: file, remoteSavedAt: savedAt, remoteDevice };
	const merged = mergeData(base, local, remote);
	if (merged.conflicts.length) {
		return {
			kind: "boxConflict",
			merged: merged.data,
			conflicts: merged.conflicts,
			base,
			remote,
			remoteFile: file,
			remoteSavedAt: savedAt,
			remoteDevice,
		};
	}
	const mergedSnapshot = snapshot(merged.data);
	if (mergedSnapshot === remoteSnapshot) return { kind: "downloaded", meta: acceptRemote(remote, file, now), remote };
	const uploadedMeta = await forceUpload(store, merged.data, file.id, now, device);
	if (mergedSnapshot === localSnapshot) return { kind: "uploaded", meta: uploadedMeta };
	return { kind: "merged", meta: uploadedMeta, remote: merged.data };
}

/** Resolves a conflict by overwriting the remote file with this device's data. */
export async function forceUpload(
	store: RemoteStore,
	local: SyncData,
	fileId: string,
	now: number,
	device?: DeviceInfo,
): Promise<SyncMeta> {
	const file = await store.update(fileId, encode(local, now, device));
	return { fileId: file.id, version: file.version, snapshot: snapshot(local), syncedAt: now };
}

/** The meta to store after replacing local data with a downloaded copy. */
export function acceptRemote(remote: SyncData, file: RemoteFile, now: number): SyncMeta {
	return { fileId: file.id, version: file.version, snapshot: snapshot(remote), syncedAt: now };
}
