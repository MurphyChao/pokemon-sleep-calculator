// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { BoxEntry } from "../core/box";
import App from "./App";

afterEach(() => {
	cleanup();
	localStorage.clear();
});

const section = (title: string) => {
	const s = [...document.querySelectorAll("section.card")].find((x) => x.querySelector("h2")?.textContent === title);
	if (!s) throw new Error(`section ${title} not found`);
	return s as HTMLElement;
};
const rowOf = (container: HTMLElement, label: string) => {
	const row = [...container.querySelectorAll("tbody tr")].find((r) => r.textContent?.startsWith(label));
	if (!row) throw new Error(`row ${label} not found`);
	return row as HTMLElement;
};

/** Impish: ▲ energy recovery, ▼ ingredient finding, which holds this milk gatherer back. */
const blastoise = (id: string, extra: Partial<BoxEntry> = {}): BoxEntry => ({
	id,
	nickname: id,
	pokemonName: "Blastoise",
	level: 80,
	ingredient: "AAA",
	nature: "Impish",
	subSkills: { lv10: "Ingredient Finder M", lv25: "Helping Speed M", lv50: "Ingredient Finder S", lv70: "Helping Speed S", lv80: "Inventory Up L" },
	...extra,
});

test("Neutralizing Mint: marked in the box, counted in the numbers, and suggested when it would make the rank S", async () => {
	// Mild: ▲ EXP, ▼ main skill chance. Against strength rolls (the first two subskills gold) this Sceptile is
	// top 8% (A), and a mint would barely help: not worth a scarce mint.
	const sceptile: BoxEntry = {
		id: "Sceptile",
		nickname: "Small gain",
		pokemonName: "Sceptile",
		level: 80,
		ingredient: "AAA",
		nature: "Mild",
		subSkills: { lv10: "Berry Finding S", lv25: "Helping Speed M", lv50: "Helping Speed S", lv70: "Skill Trigger M", lv80: "Inventory Up L" },
	};
	localStorage.setItem("pscalc.box.v1", JSON.stringify([blastoise("Plain"), blastoise("Minted", { mint: true }), sceptile]));
	render(<App />);
	const box = section("Your box");
	const rank = (label: string) => rowOf(box, label).querySelector(".rank") as HTMLElement;
	await waitFor(() => expect(rank("Plain")?.textContent).toMatch(/^A/));

	// The suggestion: A now, S with a mint (top 5.3% → 0.3%, more than halved); the minted one isn't suggested
	// anything, nor the Sceptile whose mint would barely help.
	expect(rank("Plain").querySelector(".mint-hint")?.textContent).toMatch(/^ Mint → S Top [\d.<]+%$/);
	expect(rank("Small gain").textContent).toMatch(/^A Top 8%/);
	expect(rank("Small gain").querySelector(".mint-hint")).toBeNull();
	expect(rank("Plain").querySelector(".mint-hint")?.getAttribute("title")).toMatch(/Impish nature's ▼ Ingredients holds it back here[^]*removes ▲ Energy/);
	expect(rank("Minted").textContent).toMatch(/^S /);
	expect(rank("Minted").querySelector(".mint-hint")).toBeNull();
	// The nature cell: the minted one's effects struck through after the mint leaf.
	expect(rowOf(box, "Minted").querySelector(".nature-effects.minted .mint-icon")).toBeTruthy();
	expect(rowOf(box, "Plain").querySelector(".nature-effects.minted")).toBeNull();

	// The mint filter.
	const mintFilter = within(box).getByRole("group", { name: "Mint" });
	fireEvent.click(within(mintFilter).getByLabelText("Mint → S (1)"));
	expect(box.querySelectorAll("tbody tr")).toHaveLength(1);
	expect(rowOf(box, "Plain")).toBeTruthy();
	fireEvent.click(within(mintFilter).getByLabelText("Minted (1)"));
	expect(box.querySelectorAll("tbody tr")).toHaveLength(2);
	fireEvent.click(within(mintFilter).getByText("All"));

	// Using a mint on it in the form: now S, and no longer suggested.
	fireEvent.click(within(rowOf(box, "Plain")).getByLabelText("Edit"));
	const dialog = within(screen.getByRole("dialog", { name: "Edit Pokémon" }));
	fireEvent.click(dialog.getByLabelText(/Neutralizing Mint used/));
	fireEvent.click(dialog.getByText("Save changes"));
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].mint).toBe(true);
	await waitFor(() => expect(rank("Plain").textContent).toMatch(/^S /));
	expect(rank("Plain").querySelector(".mint-hint")).toBeNull();
});

test("Neutralizing Mint: not offered for a neutral nature, and dropped when the nature becomes neutral", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([blastoise("B", { mint: true })]));
	render(<App />);
	fireEvent.click(screen.getByLabelText("Edit"));
	const dialog = within(screen.getByRole("dialog", { name: "Edit Pokémon" }));
	expect((dialog.getByLabelText(/Neutralizing Mint used/) as HTMLInputElement).checked).toBe(true);
	fireEvent.click(dialog.getByRole("button", { name: "Neutral" }));
	expect(dialog.queryByLabelText(/Neutralizing Mint used/)).toBeNull();
	fireEvent.click(dialog.getByText("Save changes"));
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].mint).toBeUndefined();
});
