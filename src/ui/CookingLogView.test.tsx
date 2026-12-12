// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import App from "./App";

// Tests run on Thursday 2026-11-05 at 12:00 (src/test-setup.ts): lunch, in the week of Monday 11/2.

afterEach(() => {
	cleanup();
	localStorage.clear();
});

const week = () => document.querySelector("table.cooking-week") as HTMLElement;
const row = (startsWith: string) => {
	const r = [...week().querySelectorAll("tbody tr")].find((x) => x.querySelector("th")?.textContent?.startsWith(startsWith));
	if (!r) throw new Error(`row ${startsWith} not found`);
	return r as HTMLElement;
};
const cell = (day: string, meal: number) => within(row(day)).getAllByRole("button")[meal];
const stats = () => (document.querySelector(".cooking-stats") as HTMLElement).textContent;
/** Picks a dish in the meal editor's picture dropdown. */
const pickDish = (name: string) => {
	fireEvent.click(within(screen.getByRole("dialog")).getByLabelText("Recipe"));
	fireEvent.click(screen.getByRole("option", { name }));
};

test("cooking log: a week of meals, entered by hand, with its totals", () => {
	render(<App />);
	fireEvent.click(screen.getByText("Cooking log"));
	// The solvers' settings don't apply here.
	expect(document.querySelector(".settings-toggle")).toBeNull();
	expect(screen.getByRole("heading", { name: "Week of 11/2 – 11/8" })).toBeTruthy();
	expect(row("Thu").className).toContain("today");
	expect(row("Sun").className).toContain("sunday");

	// Thursday lunch: Extra Tasty guacamole, with a 20% bonus from the cooking screen.
	fireEvent.click(cell("Thu", 1));
	const dialog = screen.getByRole("dialog");
	pickDish('"Bulldoze" Guacamole and Chips');
	fireEvent.change(within(dialog).getByLabelText("Final energy"), { target: { value: "211909" } });
	fireEvent.click(within(dialog).getByLabelText(/^Extra Tasty \(×2\)/));
	fireEvent.change(within(dialog).getByLabelText("Extra Tasty bonus (%)"), { target: { value: "20" } });
	expect(dialog.textContent).toContain("30% Extra Tasty chance");
	fireEvent.click(within(dialog).getByText("Save"));
	expect(screen.queryByRole("dialog")).toBeNull();

	expect(cell("Thu", 1).textContent).toBe("★ \"Bulldoze\" Guacamole and Chips211,909");
	expect(cell("Thu", 1).querySelector("img.dish-icon")?.getAttribute("src")).toMatch(/bulldoze_guacamole_and_chips/);
	// Sunday dinner, not Extra Tasty.
	fireEvent.click(cell("Sun", 2));
	pickDish('"Honey Gather" Chocolate Waffles');
	fireEvent.change(screen.getByLabelText("Final energy"), { target: { value: "140142" } });
	expect(screen.getByRole("dialog").textContent).toContain("Sunday: 30% base chance");
	fireEvent.click(screen.getByText("Save"));

	expect(stats()).toContain("Total energy352,051");
	expect(stats()).toContain("Meals cooked2 / 21");
	// Expected Extra Tasty: 30% (10% + 20% bonus) on Thursday + 30% on Sunday.
	expect(stats()).toContain("Extra Tasty1 (expected 0.6)");
	expect(stats()).toContain("Best dish\"Bulldoze\" Guacamole and Chips 211,909");
	expect(JSON.parse(localStorage.getItem("pscalc.cookingLog.v1") ?? "{}")["2026-11-05/1"]).toEqual({
		day: "2026-11-05",
		meal: 1,
		recipeId: "bulldoze_guacamole_and_chips",
		energy: 211909,
		extraTasty: true,
		tastyBonus: 20,
	});

	// Delete a meal.
	fireEvent.click(cell("Sun", 2));
	fireEvent.click(screen.getByText("Delete"));
	expect(stats()).toContain("Meals cooked1 / 21");

	// Other weeks.
	fireEvent.click(screen.getByLabelText("Previous week"));
	expect(screen.getByRole("heading", { name: "Week of 10/26 – 11/1" })).toBeTruthy();
	expect(stats()).toContain("Meals cooked0 / 21");
	fireEvent.click(screen.getByText("This week"));
	expect(screen.getByRole("heading", { name: "Week of 11/2 – 11/8" })).toBeTruthy();
});

test("cooking log: a Sunday's bonus label already holds the day's +20%, so up to +90% is accepted", () => {
	localStorage.setItem("pscalc.cookingLog.v1", JSON.stringify({ "2026-11-08/0": { day: "2026-11-08", meal: 0, tastyBonus: 50 } }));
	render(<App />);
	fireEvent.click(screen.getByText("Cooking log"));
	// 30% from skills + Sunday's 20% + the hidden 10%.
	expect(cell("Sun", 0).textContent).toBe("60% Extra Tasty chance");
	fireEvent.click(cell("Sun", 0));
	expect((screen.getByLabelText("Extra Tasty bonus (%)") as HTMLInputElement).max).toBe("90");
});

test("cooking log: a meal with only the cooking screen's bonus shows its chance, not a dish", () => {
	localStorage.setItem("pscalc.cookingLog.v1", JSON.stringify({ "2026-11-03/0": { day: "2026-11-03", meal: 0, tastyBonus: 15 } }));
	render(<App />);
	fireEvent.click(screen.getByText("Cooking log"));
	expect(cell("Tue", 0).textContent).toBe("25% Extra Tasty chance");
	expect(stats()).toContain("Meals cooked0 / 21");
	// Nothing cooked: no luck section.
	expect(document.querySelector(".cooking-luck")).toBeNull();
});

test("cooking log: the week's luck, as comments and a chart of Extra Tasty (or its energy) against what was expected", () => {
	// Monday to Wednesday of the week of 11/2, every meal at a 40% chance; Extra Tasty on Monday lunch only.
	const log: Record<string, object> = {};
	for (const day of ["2026-11-02", "2026-11-03", "2026-11-04"]) {
		for (const meal of [0, 1, 2]) {
			const tasty = day === "2026-11-02" && meal === 1;
			log[`${day}/${meal}`] = { day, meal, recipeId: "fancy_apple_curry", energy: tasty ? 20000 : 10000, extraTasty: tasty, tastyBonus: 30 };
		}
	}
	localStorage.setItem("pscalc.cookingLog.v1", JSON.stringify(log));
	render(<App />);
	fireEvent.click(screen.getByText("Cooking log"));
	const luck = document.querySelector(".cooking-luck") as HTMLElement;
	expect(within(luck).getByRole("heading", { name: "Luck this week" })).toBeTruthy();
	// 1 from 9 × 40% = 3.6 expected: about 4% of weeks with these chances do worse.
	expect(luck.textContent).toContain("Unlucky week: 1 Extra Tasty from 3.6 expected; only 4% of weeks");
	expect(luck.textContent).toContain("7 meals in a row without Extra Tasty, and counting");
	expect(luck.textContent).toContain("Extra Tasty added 10,000 energy, against 36,000 expected");
	expect(within(luck).getByRole("img").getAttribute("aria-label")).toBe("Extra Tasty dishes through the week: 1, against 3.6 expected");
	fireEvent.click(within(luck).getByRole("button", { name: "Bonus energy" }));
	expect(within(luck).getByRole("img").getAttribute("aria-label")).toBe(
		"Energy Extra Tasty added through the week: 10,000, against 36,000 expected",
	);
	// Hovering a meal (Monday lunch) shows it and the totals so far.
	const svg = within(luck).getByRole("img");
	svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 220, right: 640, bottom: 220, x: 0, y: 0, toJSON: () => ({}) });
	fireEvent.pointerMove(svg, { clientX: 52 + 1.5 * (576 / 21), clientY: 100 });
	expect((luck.querySelector(".luck-tooltip") as HTMLElement).textContent).toContain("So far: 10,000 (expected 8,000)");
});
