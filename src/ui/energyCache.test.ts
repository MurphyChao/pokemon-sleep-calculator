import type { EnergyTabInput, EnergyTabResult } from "../core/energyTab";
import type { ComputeTask } from "./computeTasks";
import { cachedEnergy, clearEnergyCache, requestEnergy } from "./energyCache";
import { type EnergyStoreBackend, energyKeyId, maxSavedEnergy, type SavedEnergy, setEnergyStoreBackend } from "./energyStore";

/** A fake worker pool: each job's result is given by the test, and cancels are counted. */
const jobs: { task: ComputeTask; resolve: (r: EnergyTabResult) => void; reject: (e: Error) => void; cancelled: boolean }[] = [];
vi.mock("./computePool", () => ({
	computePool: () => ({
		run: (task: ComputeTask) => {
			const job = { task, resolve: (_: EnergyTabResult) => {}, reject: (_: Error) => {}, cancelled: false };
			const promise = new Promise<EnergyTabResult>((resolve, reject) => {
				job.resolve = resolve;
				job.reject = reject;
			});
			jobs.push(job);
			return { promise, cancel: () => (job.cancelled = true) };
		},
	}),
}));

/** IndexedDB stand-in. */
function memoryBackend() {
	const results = new Map<string, SavedEnergy>();
	const meta = new Map<string, { id: string; version: string; used: number }>();
	const backend: EnergyStoreBackend = {
		get: async (id) => results.get(id),
		put: async (id, saved, m) => {
			results.set(id, saved);
			meta.set(id, m);
		},
		touch: async (m) => void meta.set(m.id, m),
		list: async () => [...meta.values()],
		remove: async (ids) => {
			for (const id of ids) {
				results.delete(id);
				meta.delete(id);
			}
		},
	};
	return { backend, results, meta };
}

const input = { box: [] } as unknown as EnergyTabInput;
const result = (total: number) => ({ analysis: { best: { energy: { total } } } }) as unknown as EnergyTabResult;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

let store: ReturnType<typeof memoryBackend>;
beforeEach(() => {
	jobs.length = 0;
	clearEnergyCache();
	store = memoryBackend();
	setEnergyStoreBackend(store.backend);
});

test("one worker job for everyone asking for the same key; its result is kept in memory and saved", async () => {
	const a = requestEnergy("k", input);
	const b = requestEnergy("k", input);
	await tick();
	expect(jobs).toHaveLength(1);
	jobs[0].resolve(result(5));
	expect((await a?.promise)?.analysis.best.energy.total).toBe(5);
	expect((await b?.promise)?.analysis.best.energy.total).toBe(5);
	expect(cachedEnergy("k")).toBeDefined();
	await tick();
	expect(store.results.get(energyKeyId("k"))).toMatchObject({ key: "k", version: __ENERGY_VERSION__ });
});

test("handed over in the same render (the warm-up letting go as the tab opens), the work goes on", async () => {
	const warmup = requestEnergy("k", input);
	await tick();
	warmup?.release();
	const tab = requestEnergy("k", input);
	await tick();
	expect(jobs).toHaveLength(1);
	expect(jobs[0].cancelled).toBe(false);
	tab?.release();
	await tick();
	expect(jobs[0].cancelled).toBe(true);
	// Asked again later: a new job.
	requestEnergy("k", input);
	await tick();
	expect(jobs).toHaveLength(2);
});

test("a result saved in the browser is used without a worker job, unless it's from another version or key", async () => {
	await store.backend.put(energyKeyId("saved"), { key: "saved", version: __ENERGY_VERSION__, result: result(7) }, { id: energyKeyId("saved"), version: __ENERGY_VERSION__, used: 1 });
	expect((await requestEnergy("saved", input)?.promise)?.analysis.best.energy.total).toBe(7);
	expect(jobs).toHaveLength(0);

	await store.backend.put(energyKeyId("old"), { key: "old", version: "older", result: result(1) }, { id: energyKeyId("old"), version: "older", used: 1 });
	// Same id, different key (a hash collision): not this key's result.
	await store.backend.put(energyKeyId("other"), { key: "not other", version: __ENERGY_VERSION__, result: result(1) }, { id: energyKeyId("other"), version: __ENERGY_VERSION__, used: 1 });
	requestEnergy("old", input);
	requestEnergy("other", input);
	await tick();
	expect(jobs).toHaveLength(2);
});

test(`keeps the ${maxSavedEnergy} most recently used results, and none from other versions`, async () => {
	await store.backend.put("stale", { key: "x", version: "older", result: result(0) }, { id: "stale", version: "older", used: 0 });
	for (let i = 0; i < maxSavedEnergy + 2; i++) {
		const req = requestEnergy(`k${i}`, input);
		await tick();
		jobs[i].resolve(result(i));
		await req?.promise;
		await tick();
	}
	const kept = [...store.meta.values()];
	expect(kept).toHaveLength(maxSavedEnergy);
	expect(kept.every((m) => m.version === __ENERGY_VERSION__)).toBe(true);
	expect(store.results.has(energyKeyId("k0"))).toBe(false);
	expect(store.results.has(energyKeyId(`k${maxSavedEnergy + 1}`))).toBe(true);
});

test("a failed job doesn't stick: the next request tries again", async () => {
	const failing = requestEnergy("k", input);
	await tick();
	jobs[0].reject(new Error("worker failed"));
	await expect(failing?.promise).rejects.toThrow("worker failed");
	expect(cachedEnergy("k")).toBeUndefined();
	const again = requestEnergy("k", input);
	await tick();
	expect(jobs).toHaveLength(2);
	jobs[1].resolve(result(3));
	expect((await again?.promise)?.analysis.best.energy.total).toBe(3);
});
