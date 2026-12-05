// @vitest-environment jsdom
import { storedResults } from "./storedResults";

afterEach(() => {
	localStorage.clear();
	// Back to the fixed date of test-setup.ts.
	vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-05T12:00:00"), shouldAdvanceTime: true });
});

test("results saved under this rating version are used again; those under another version start over", () => {
	localStorage.setItem("results-now", JSON.stringify({ version: __RATING_VERSION__, entries: [["a", 1]] }));
	localStorage.setItem("results-old", JSON.stringify({ version: "older", entries: [["a", 1]] }));
	localStorage.setItem("results-build", JSON.stringify({ build: "123", entries: [["a", 1]] }));
	expect(storedResults<number>("results-now", 10).get("a")).toBe(1);
	expect(storedResults<number>("results-old", 10).has("a")).toBe(false);
	expect(storedResults<number>("results-build", 10).has("a")).toBe(false);
});

test("saved a moment later, the most recently used ones when there are too many", () => {
	vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: new Date("2026-11-05T12:00:00") });
	const store = storedResults<number>("results", 2);
	store.set("a", 1);
	store.set("b", 2);
	store.get("a");
	store.set("c", 3);
	expect(localStorage.getItem("results")).toBeNull();
	vi.advanceTimersByTime(1000);
	const saved = JSON.parse(localStorage.getItem("results") ?? "{}");
	expect(saved.version).toBe(__RATING_VERSION__);
	expect(saved.entries).toEqual([["a", 1], ["c", 3]]);
});
