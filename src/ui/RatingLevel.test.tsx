// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";

afterEach(() => {
	cleanup();
	localStorage.clear();
});

test("Rarity and Rank are judged at Lv60 by default, and at Lv70 or Lv80 when chosen", async () => {
	// Great subskills in the first three slots, useless ones at Lv70 and Lv80: S at Lv60, not at Lv80.
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			{
				id: "s",
				pokemonName: "Sceptile",
				level: 30,
				ingredient: "AAA",
				nature: "Adamant",
				subSkills: { lv10: "Berry Finding S", lv25: "Helping Speed M", lv50: "Helping Speed S", lv70: "Sleep EXP Bonus", lv80: "Research EXP Bonus" },
			},
		]),
	);
	render(<App />);
	const levels = screen.getByRole("group", { name: "Judge Rarity & Rank at" });
	expect(within(levels).getByText("Lv60").getAttribute("aria-pressed")).toBe("true");
	const rarity = () => document.querySelector("tbody .rating:not(.rank)") as HTMLElement;
	const rank = () => document.querySelector("tbody .rank") as HTMLElement;
	await waitFor(() => expect(rank()?.textContent).toMatch(/^[SABCD] /));
	await waitFor(() => expect(rarity()?.textContent).toMatch(/^S /));
	expect(rank().getAttribute("title")).toMatch(/at Lv60/);

	fireEvent.click(within(levels).getByText("Lv80"));
	expect(JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}").ratingLevel).toBe(80);
	await waitFor(() => expect(rarity()?.textContent).toMatch(/^[ABCD] /));
	await waitFor(() => expect(rank()?.getAttribute("title")).toMatch(/at Lv80/));

	fireEvent.click(within(levels).getByText("Lv60"));
	await waitFor(() => expect(rarity()?.textContent).toMatch(/^S /));
});

test("Best shows each Pokémon's best Rarity and Rank across Lv60, 70 and 80, noting the level unless Lv60", async () => {
	localStorage.setItem("pscalc.yieldOptions", JSON.stringify({ ratingLevel: "best" }));
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			// Best at Lv60: strong early subskills, useless late ones.
			{
				id: "s",
				nickname: "Early",
				pokemonName: "Sceptile",
				level: 30,
				ingredient: "AAA",
				nature: "Adamant",
				subSkills: { lv10: "Berry Finding S", lv25: "Helping Speed M", lv50: "Helping Speed S", lv70: "Sleep EXP Bonus", lv80: "Research EXP Bonus" },
			},
			// Best at Lv80: good subskills in every slot (A at Lv60, S at Lv80).
			{
				id: "b",
				nickname: "Late",
				pokemonName: "Blastoise",
				level: 80,
				ingredient: "AAA",
				nature: "Impish",
				subSkills: { lv10: "Ingredient Finder M", lv25: "Helping Speed M", lv50: "Ingredient Finder S", lv70: "Helping Speed S", lv80: "Inventory Up L" },
			},
		]),
	);
	render(<App />);
	expect(within(screen.getByRole("group", { name: "Judge Rarity & Rank at" })).getByText("Best").getAttribute("aria-pressed")).toBe("true");
	const row = (name: string) => [...document.querySelectorAll("tbody tr")].find((r) => r.textContent?.startsWith(name)) as HTMLElement;
	const rarity = (name: string) => row(name)?.querySelector(".rating:not(.rank)") as HTMLElement;
	await waitFor(() => expect(rarity("Late")?.textContent).toMatch(/^S /), { timeout: 10000 });
	await waitFor(() => expect(rarity("Early")?.textContent).toMatch(/^S /));
	// The note: only where the best is at Lv70 or Lv80.
	expect(rarity("Late").querySelector(".level-note")?.textContent).toBe("at Lv80");
	expect(rarity("Early").querySelector(".level-note")).toBeNull();
	// Every level in the tooltip.
	expect(rarity("Late").getAttribute("title")).toMatch(/Best of the levels: Lv60 A Top [\d.]+% · Lv70 [SA] Top [\d.]+% · Lv80 S Top [\d.]+%/);
	// Rank too.
	await waitFor(() => expect(row("Late").querySelector(".rank")?.getAttribute("title")).toMatch(/Best of the levels: Lv60/));
});
