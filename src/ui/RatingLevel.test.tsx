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
