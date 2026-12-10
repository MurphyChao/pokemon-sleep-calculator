import { describe, expect, it } from "vitest";
import { resolveBoxConflicts } from "./merge";
import { decode, encode, forceUpload, type RemoteStore, type SyncData, type SyncMeta, type SyncResult, sync } from "./sync";

/** In-memory stand-in for the Drive file; `files` is shared so several devices can use one. */
function fakeStore(files: Map<string, { content: string; version: number }> = new Map()) {
	let next = 1;
	const store: RemoteStore = {
		async find() {
			const [id, f] = [...files][0] ?? [];
			return id && f ? { id, version: String(f.version) } : undefined;
		},
		async download(id) {
			return files.get(id)?.content ?? "";
		},
		async create(content) {
			const id = `file${next++}`;
			files.set(id, { content, version: 1 });
			return { id, version: "1" };
		},
		async update(id, content) {
			const f = files.get(id);
			if (!f) throw new Error("missing");
			f.content = content;
			f.version++;
			return { id, version: String(f.version) };
		},
	};
	return { store, files };
}

const box = (...names: string[]) => JSON.stringify(names.map((pokemonName) => ({ id: pokemonName, pokemonName })));

/** The meta a finished sync left, failing the test on a question for the user. */
function metaOf(result: SyncResult): SyncMeta {
	if (!("meta" in result)) throw new Error(`expected a finished sync, got ${result.kind}`);
	return result.meta;
}
const data = (names: string[], extra: SyncData = {}): SyncData => ({ "pscalc.box.v1": box(...names), ...extra });

describe("sync", () => {
	it("uploads when Drive has no file yet", async () => {
		const { store, files } = fakeStore();
		const result = await sync(store, data(["Pikachu"]), undefined, 1);
		expect(result.kind).toBe("uploaded");
		expect(decode([...files.values()][0].content).data).toEqual(data(["Pikachu"]));
	});

	it("does nothing when neither side changed", async () => {
		const { store } = fakeStore();
		const local = data(["Pikachu"]);
		const first = await sync(store, local, undefined, 1);
		expect((await sync(store, local, metaOf(first), 2)).kind).toBe("upToDate");
	});

	it("uploads local changes and downloads remote ones", async () => {
		const shared = fakeStore();
		const a = await sync(shared.store, data(["Pikachu"]), undefined, 1);

		// A second device starting empty takes the Drive copy without asking.
		const b = await sync(shared.store, { "pscalc.lang": '"en"' }, undefined, 2);
		expect(b.kind).toBe("downloaded");
		if (b.kind !== "downloaded") throw new Error();
		expect(b.remote).toEqual(data(["Pikachu"]));

		// B adds a Pokémon and uploads; A then downloads it.
		const b2 = await sync(shared.store, data(["Pikachu", "Eevee"]), b.meta, 3);
		expect(b2.kind).toBe("uploaded");
		const a2 = await sync(shared.store, data(["Pikachu"]), metaOf(a), 4);
		expect(a2.kind).toBe("downloaded");
		if (a2.kind !== "downloaded") throw new Error();
		expect(a2.remote).toEqual(data(["Pikachu", "Eevee"]));
	});

	it("merges changes on both sides: Pokémon added on each, a setting changed on one", async () => {
		const { store, files } = fakeStore();
		const first = await sync(store, data(["Pikachu"], { "pscalc.levelScale": "60" }), undefined, 1);
		const [id] = [...files.keys()];
		// Another device adds Eevee and changes level scaling.
		await store.update(id, encode(data(["Pikachu", "Eevee"], { "pscalc.levelScale": "70" }), 2));

		const result = await sync(store, data(["Pikachu", "Bulbasaur"], { "pscalc.levelScale": "60" }), metaOf(first), 3);
		expect(result.kind).toBe("merged");
		if (result.kind !== "merged") throw new Error();
		const merged = data(["Pikachu", "Bulbasaur", "Eevee"], { "pscalc.levelScale": "70" });
		expect(result.remote).toEqual(merged);
		expect(decode(files.get(id)?.content ?? "").data).toEqual(merged);
		expect((await sync(store, merged, result.meta, 4)).kind).toBe("upToDate");
	});

	it("keeps this device's setting when both changed it, without asking", async () => {
		const { store, files } = fakeStore();
		const first = await sync(store, data(["Pikachu"], { "pscalc.levelScale": "60" }), undefined, 1);
		const [id] = [...files.keys()];
		await store.update(id, encode(data(["Pikachu"], { "pscalc.levelScale": "70" }), 2));
		const result = await sync(store, data(["Pikachu"], { "pscalc.levelScale": "80" }), metaOf(first), 3);
		expect(result.kind).toBe("uploaded");
		expect(decode(files.get(id)?.content ?? "").data["pscalc.levelScale"]).toBe("80");
	});

	it("asks only about a Pokémon changed on both sides, the rest merged", async () => {
		const { store, files } = fakeStore();
		const pika = (level: number) => ({ id: "p", pokemonName: "Pikachu", level });
		const boxOf = (...entries: object[]) => ({ "pscalc.box.v1": JSON.stringify(entries) });
		const first = await sync(store, boxOf(pika(10)), undefined, 1);
		const [id] = [...files.keys()];
		await store.update(id, encode(boxOf(pika(12), { id: "e", pokemonName: "Eevee" }), 2));

		const result = await sync(store, boxOf(pika(11)), metaOf(first), 3);
		expect(result.kind).toBe("boxConflict");
		if (result.kind !== "boxConflict") throw new Error();
		// No device recorded by that upload (an older version of the app).
		expect(result.remoteDevice).toBeUndefined();
		expect(result.remoteSavedAt).toBe(2);
		expect(result.conflicts).toEqual([{ id: "p", local: pika(11), remote: pika(12) }]);
		expect(JSON.parse(result.merged["pscalc.box.v1"])).toEqual([pika(11), { id: "e", pokemonName: "Eevee" }]);

		const chosen = resolveBoxConflicts(result.merged, result.conflicts, { p: "remote" });
		expect(JSON.parse(chosen["pscalc.box.v1"])).toEqual([pika(12), { id: "e", pokemonName: "Eevee" }]);
		const meta = await forceUpload(store, chosen, result.remoteFile.id, 4);
		expect((await sync(store, chosen, meta, 5)).kind).toBe("upToDate");
	});

	it("asks before replacing a never-synced device's own box", async () => {
		const { store } = fakeStore();
		await sync(store, data(["Pikachu"]), undefined, 1);
		expect((await sync(store, data(["Eevee"]), undefined, 2)).kind).toBe("conflict");
	});

	it("treats identical data on both sides as up to date", async () => {
		const { store } = fakeStore();
		await sync(store, data(["Pikachu"]), undefined, 1);
		expect((await sync(store, data(["Pikachu"]), undefined, 2)).kind).toBe("upToDate");
	});

	it("records the uploading device, and names it to the other device when there's a question", async () => {
		const { store, files } = fakeStore();
		const phone = { os: "iPhone", browser: "Safari" };
		const first = await sync(store, data(["Pikachu"]), undefined, 1, phone);
		expect(decode([...files.values()][0].content).device).toEqual(phone);
		// The phone edits Pikachu; the PC, which last synced at the same point, edits it too.
		const edited = (level: number) => ({ "pscalc.box.v1": JSON.stringify([{ id: "Pikachu", pokemonName: "Pikachu", level }]) });
		const phoneMeta = metaOf(first);
		await sync(store, edited(12), phoneMeta, 2, phone);
		const pc = await sync(store, edited(11), phoneMeta, 3, { os: "Windows", browser: "Chrome" });
		expect(pc).toMatchObject({ kind: "boxConflict", remoteDevice: phone, remoteSavedAt: 2 });
	});

	it("rejects files that aren't ours", () => {
		expect(() => decode(JSON.stringify({ hello: 1 }))).toThrow();
	});
});
