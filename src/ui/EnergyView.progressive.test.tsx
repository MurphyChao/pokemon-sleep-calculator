// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import type { BoxEntry } from "../core/box";
import App from "./App";
import type { ComputePool } from "./computePool";
import { type ComputeTask, runComputeTask } from "./computeTasks";
import { clearEnergyCache } from "./energyCache";
import { setEnergyStoreBackend } from "./energyStore";

/**
 * A pool of 2 workers like the real one, run on a later tick on the page. The energy tab's searches after the
 * best team wait until the test lets them finish, to see what the tab shows meanwhile.
 */
const held: (() => void)[] = [];
const same = (a: string[], b: string[]) => a.join() === b.join();
const isBestTeam = (task: ComputeTask) =>
	task.kind === "energyTeams" &&
	task.jobs.length === 1 &&
	same(task.jobs[0].pinned, task.input.pinned) &&
	same(task.jobs[0].excluded, task.input.excluded);
const fakePool: ComputePool = {
	size: 2,
	run: ((task: ComputeTask) => {
		let cancelled = false;
		const promise = new Promise((resolve, reject) => {
			const finish = () => {
				if (cancelled) return;
				try {
					resolve(structuredClone(runComputeTask(structuredClone(task))));
				} catch (e) {
					reject(e);
				}
			};
			if (task.kind === "energyTeams" && !isBestTeam(task)) held.push(finish);
			else setTimeout(finish, 0);
		});
		return { promise, cancel: () => (cancelled = true) };
	}) as unknown as ComputePool["run"],
};
vi.mock("./computePool", () => ({ computePool: () => fakePool }));

const entry = (id: string, pokemonName: string, ingredient: BoxEntry["ingredient"], skillLevel?: number): BoxEntry => ({
	id,
	pokemonName,
	level: 60,
	ingredient,
	nature: "Serious",
	subSkills: {},
	skillLevel,
});
const section = (title: string) => {
	const s = [...document.querySelectorAll("section.card")].find((x) => x.querySelector("h2")?.textContent === title);
	if (!s) throw new Error(`section ${title} not found`);
	return s as HTMLElement;
};

beforeEach(() => {
	clearEnergyCache();
	setEnergyStoreBackend(undefined);
});
afterEach(() => {
	cleanup();
	localStorage.clear();
	held.length = 0;
});

test("the best team shows as soon as it's known; the bench, swap partner and \"Without it\" follow", async () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			entry("sandslash", "Sandslash", "ABC", 6),
			entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
			entry("meow", "Meowscarada", "AAA"),
			entry("drag", "Dragonite", "ABB"),
			entry("spirit", "Spiritomb", "AAA"),
			entry("amoon", "Amoonguss", "AAA"),
			entry("raichu", "Raichu", "AAA", 6),
			entry("crustle", "Crustle", "AAA"),
		]),
	);
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	expect(screen.getByRole("status").textContent).toBe("Working out the best team…");
	// The best team, while the rest is held back.
	await waitFor(() => expect(section("Best team").textContent).toMatch(/[\d,]+ strength \/ day/));
	await waitFor(() => expect(held.length).toBe(2));
	expect(document.querySelector(".energy-view.stale")).toBeNull();
	expect(section("Bench").textContent).toContain("Working out the bench and swap partner…");
	expect(section("Swap partner").textContent).toContain("Working out the bench and swap partner…");
	const rows = [...section("Best team").querySelectorAll("tbody tr:not(.total)")];
	expect(rows.length).toBeGreaterThan(0);
	expect(rows.every((r) => r.textContent?.includes("…"))).toBe(true);
	// The rest arrives: the bench and swap card fill in.
	await act(async () => held.splice(0).forEach((finish) => finish()));
	await waitFor(() => expect(section("Bench").querySelector("table")).not.toBeNull());
	expect(screen.queryByText("Working out the bench and swap partner…")).toBeNull();
	expect(section("Bench").querySelectorAll("tbody tr").length).toBeGreaterThan(0);
});
