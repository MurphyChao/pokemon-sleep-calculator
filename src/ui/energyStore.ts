import type { EnergyTabResult } from "../core/energyTab";

/**
 * The energy solver's results kept in the browser across visits: the few most recently used, saved under
 * __ENERGY_VERSION__ (a version of the app that works them out differently starts over). In IndexedDB, not
 * localStorage: each is ~200 KB for a box of 60, and localStorage holds ~5 MB for everything. Its key (the
 * box and settings, ~20 KB) is saved with it and compared in full, so a hash collision can't show another
 * team.
 */
export interface SavedEnergy {
	key: string;
	version: string;
	result: EnergyTabResult;
}

interface Meta {
	id: string;
	version: string;
	used: number;
}

/** Where results are saved: IndexedDB in the browser, a Map in tests. */
export interface EnergyStoreBackend {
	get(id: string): Promise<SavedEnergy | undefined>;
	/** Saves a result and when it was used. */
	put(id: string, saved: SavedEnergy, meta: Meta): Promise<void>;
	/** Marks a result as used now. */
	touch(meta: Meta): Promise<void>;
	list(): Promise<Meta[]>;
	remove(ids: string[]): Promise<void>;
}

/** Results kept: a week's dish with and without a few pins, or the dishes of the week's rotation. */
export const maxSavedEnergy = 6;

/** A 53-bit hash of the key (cyrb53), as the record's id. */
export function energyKeyId(key: string): string {
	let h1 = 0xdeadbeef;
	let h2 = 0x41c6ce57;
	for (let i = 0; i < key.length; i++) {
		const c = key.charCodeAt(i);
		h1 = Math.imul(h1 ^ c, 2654435761);
		h2 = Math.imul(h2 ^ c, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const dbName = "pscalc-energy";
const resultsStore = "results";
const metaStore = "meta";

function request<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

function done(tx: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
	});
}

function indexedDbBackend(): EnergyStoreBackend | undefined {
	if (typeof indexedDB === "undefined") return undefined;
	let db: Promise<IDBDatabase> | undefined;
	const open = () => {
		db ??= new Promise<IDBDatabase>((resolve, reject) => {
			const req = indexedDB.open(dbName, 1);
			req.onupgradeneeded = () => {
				req.result.createObjectStore(resultsStore);
				req.result.createObjectStore(metaStore, { keyPath: "id" });
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
		return db;
	};
	return {
		async get(id) {
			const tx = (await open()).transaction(resultsStore, "readonly");
			return (await request(tx.objectStore(resultsStore).get(id))) as SavedEnergy | undefined;
		},
		async put(id, saved, meta) {
			const tx = (await open()).transaction([resultsStore, metaStore], "readwrite");
			tx.objectStore(resultsStore).put(saved, id);
			tx.objectStore(metaStore).put(meta);
			await done(tx);
		},
		async touch(meta) {
			const tx = (await open()).transaction(metaStore, "readwrite");
			tx.objectStore(metaStore).put(meta);
			await done(tx);
		},
		async list() {
			const tx = (await open()).transaction(metaStore, "readonly");
			return (await request(tx.objectStore(metaStore).getAll())) as Meta[];
		},
		async remove(ids) {
			const tx = (await open()).transaction([resultsStore, metaStore], "readwrite");
			for (const id of ids) {
				tx.objectStore(resultsStore).delete(id);
				tx.objectStore(metaStore).delete(id);
			}
			await done(tx);
		},
	};
}

let backend: EnergyStoreBackend | null | undefined;
function store(): EnergyStoreBackend | undefined {
	if (backend === undefined) backend = indexedDbBackend() ?? null;
	return backend ?? undefined;
}

/** For tests: a backend to use instead of IndexedDB (undefined: none). */
export function setEnergyStoreBackend(b: EnergyStoreBackend | undefined) {
	backend = b ?? null;
}

/** The saved result for this key under this version, if any (marked as used now). Never throws. */
export async function loadSavedEnergy(key: string): Promise<EnergyTabResult | undefined> {
	const s = store();
	if (!s) return undefined;
	try {
		const id = energyKeyId(key);
		const saved = await s.get(id);
		if (!saved || saved.version !== __ENERGY_VERSION__ || saved.key !== key) return undefined;
		await s.touch({ id, version: __ENERGY_VERSION__, used: Date.now() });
		return saved.result;
	} catch {
		return undefined;
	}
}

/** Saves a result, then drops those of other versions and all but the most recently used. Never throws. */
export async function saveEnergy(key: string, result: EnergyTabResult): Promise<void> {
	const s = store();
	if (!s) return;
	try {
		const id = energyKeyId(key);
		await s.put(id, { key, version: __ENERGY_VERSION__, result }, { id, version: __ENERGY_VERSION__, used: Date.now() });
		const metas = await s.list();
		const current = metas.filter((m) => m.version === __ENERGY_VERSION__).sort((a, b) => b.used - a.used);
		const drop = [...metas.filter((m) => m.version !== __ENERGY_VERSION__), ...current.slice(maxSavedEnergy)].map((m) => m.id);
		if (drop.length > 0) await s.remove(drop);
	} catch {
		// Storage full or unavailable: the result stays in memory for this visit.
	}
}
