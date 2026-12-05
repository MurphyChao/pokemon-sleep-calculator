// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { vi } from "vitest";
import type { BoxEntry } from "../core/box";
import App from "./App";
import type { ComputePool } from "./computePool";
import { type ComputeTask, runComputeTask } from "./computeTasks";
import { clearEnergyCache } from "./energyCache";
import { setEnergyStoreBackend } from "./energyStore";

/**
 * A worker pool like the real one, run on a later tick on the page. Energy solver jobs wait until the test lets
 * them finish, to see what the tab shows meanwhile.
 */
const held: (() => void)[] = [];
const fakePool: ComputePool = {
	run: ((task: ComputeTask) => {
		let cancelled = false;
		const promise = new Promise((resolve, reject) => {
			const finish = () => {
				if (cancelled) return;
				try {
					resolve(runComputeTask(task));
				} catch (e) {
					reject(e);
				}
			};
			if (task.kind === "energyTab") held.push(finish);
			else setTimeout(finish, 0);
		});
		return { promise, cancel: () => (cancelled = true) };
	}) as unknown as ComputePool["run"],
} as ComputePool;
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
/** Lets the held energy solver jobs finish. */
const finishHeld = () => act(() => held.splice(0).forEach((finish) => finish()));

beforeEach(() => {
	clearEnergyCache();
	setEnergyStoreBackend(undefined);
});
afterEach(() => {
	cleanup();
	localStorage.clear();
	held.length = 0;
});

test("with web workers, the page never works out the energy solver itself: it shows the last team, dimmed, until the new one is ready", async () => {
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
		]),
	);
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	// Nothing to show yet: a note while the worker works it out.
	expect(screen.getByRole("status").textContent).toBe("Working out the best team…");
	await waitFor(() => expect(held.length).toBeGreaterThan(0));
	await finishHeld();
	await waitFor(() => expect(section("Best team").textContent).toMatch(/[\d,]+ strength \/ day/));
	expect(document.querySelector(".energy-view.stale")).toBeNull();

	// Exclude a member: the last team stays, dimmed, until the worker is done.
	const rows = () => [...section("Best team").querySelectorAll("tbody tr:not(.total)")] as HTMLElement[];
	fireEvent.click(within(rows()[0]).getByLabelText("Exclude"));
	expect(document.querySelector(".energy-view.stale")).not.toBeNull();
	expect(within(section("Best team")).getByRole("status").textContent).toMatch(/^Updating…/);
	await waitFor(() => expect(held.length).toBeGreaterThan(0));
	await finishHeld();
	await waitFor(() => expect(document.querySelector(".energy-view.stale")).toBeNull());
	expect(section("Bench").textContent).toContain("excluded");
});
