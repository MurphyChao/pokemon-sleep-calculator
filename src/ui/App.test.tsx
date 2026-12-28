// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { BoxEntry } from "../core/box";
import { upcomingEvents } from "../core/event";
import type { SubSkillType } from "../vendor/pokesleep-tool/util/SubSkill";
import App from "./App";

const entry = (
	id: string,
	pokemonName: string,
	ingredient: BoxEntry["ingredient"],
	skillLevel?: number,
): BoxEntry => ({ id, pokemonName, level: 60, ingredient, nature: "Serious", subSkills: {}, skillLevel });

afterEach(() => {
	cleanup();
	localStorage.clear();
});

const sections = () => [...document.querySelectorAll("section.card")] as HTMLElement[];
const section = (title: string) => {
	const s = sections().find((x) => x.querySelector("h2")?.textContent === title);
	if (!s) throw new Error(`section ${title} not found`);
	return s;
};
const rowOf = (container: HTMLElement, label: string) => {
	const row = [...container.querySelectorAll("tbody tr")].find((r) => r.textContent?.startsWith(label));
	if (!row) throw new Error(`row ${label} not found`);
	return row as HTMLElement;
};

function renderSolver(box: BoxEntry[]) {
	localStorage.setItem("pscalc.box.v1", JSON.stringify(box));
	render(<App />);
	fireEvent.click(screen.getByText("Slot solver"));
}

test("Scald Chunky Salad: auto team, bench ranking, and moving Sandslash onto the team", () => {
	renderSolver([
		entry("sandslash", "Sandslash", "ABC", 6),
		entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
		entry("gourgeist2", "Gourgeist (Jumbo)", "AAA"),
		entry("meow", "Meowscarada", "AAA"),
		entry("meow2", "Meowscarada", "AAA"),
		entry("drag", "Dragonite", "ABB"),
		entry("spirit", "Spiritomb", "AAA"),
		entry("amoon", "Amoonguss", "AAA"),
		entry("quag", "Quagsire", "AAA"),
	]);
	expect(screen.getByText(/Pot size needed/).textContent).toContain("95");

	const team = section("Current team");
	expect(team.textContent).toMatch(/\d+\.\d\d slots needed/);
	expect(team.textContent).toContain("Sandslash"); // skill Lv6 Sandslash is worth a slot here

	// Move Sandslash to the bench. The remaining team was built around it, so adding it back
	// either makes the dish possible again or saves slots.
	fireEvent.click(within(rowOf(team, "Sandslash")).getByLabelText("To bench"));
	const bench = section("Bench");
	expect(rowOf(bench, "Sandslash").textContent).toMatch(/Makes it possible|−\d\.\d\d/);
	// Independent of the current team: skill Lv6 Sandslash saves about 0.47 slots vs. the best team without it.
	const cells = rowOf(bench, "Sandslash").querySelectorAll("td");
	// Columns end with: Saves (current team), Saves (vs. best), Extra Tasty, Replaces, button.
	expect(Number(cells[cells.length - 4].textContent?.replace("−", ""))).toBeCloseTo(0.47, 1);

	// And back to the team.
	fireEvent.click(within(rowOf(bench, "Sandslash")).getByLabelText("To team"));
	expect(rowOf(section("Current team"), "Sandslash")).toBeTruthy();
});

test("box shortfall is reported and pinning counts a full slot", () => {
	renderSolver([entry("spirit", "Spiritomb", "AAA"), entry("meow", "Meowscarada", "AAA")]);
	expect(screen.getByText(/whole box can't gather enough/)).toBeTruthy();
	const before = section("Current team").textContent;
	expect(before).toMatch(/\d+\.\d\d slots needed/);
	fireEvent.click(within(rowOf(section("Current team"), "Spiritomb")).getByLabelText("Pin"));
	expect(JSON.parse(localStorage.getItem("pscalc.pinned") ?? "[]")).toEqual(["spirit"]);
});

test("saves a Good-Night Ribbon, and can keep a Pokémon from evolving with both forms' helping times shown", () => {
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	fireEvent.change(dialog.getByPlaceholderText("Type to search"), { target: { value: "Chansey" } });
	// Not offered until the ribbon makes it faster than a Blissey (at 2,000 h).
	expect(dialog.queryByLabelText(/Keep as/)).toBeNull();
	fireEvent.change(dialog.getByLabelText(/Good-Night Ribbon/), { target: { value: "2" } });
	expect(dialog.queryByLabelText(/Keep as/)).toBeNull();
	fireEvent.change(dialog.getByLabelText(/Good-Night Ribbon/), { target: { value: "4" } });
	expect(dialog.getByText(/Helps every \d+:\d\d as Chansey, every \d+:\d\d as Blissey/)).toBeTruthy();
	fireEvent.click(dialog.getByLabelText(/Keep as Chansey/));
	fireEvent.click(dialog.getByText("Add to box"));
	const [saved] = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]");
	expect(saved).toMatchObject({ pokemonName: "Chansey", ribbon: 4, keepForm: true });
	expect(screen.getByText("2,000 h")).toBeTruthy();
	expect(screen.getByText("kept in this form")).toBeTruthy();
});

test("imports an iqdooh.top box file: shows what's new, then adds only that", async () => {
	const mine: BoxEntry = {
		id: "mine",
		pokemonName: "Charmander",
		level: 25,
		ingredient: "AAA",
		nature: "Brave",
		subSkills: { lv10: "Helping Speed M", lv25: "Ingredient Finder S" },
	};
	localStorage.setItem("pscalc.box.v1", JSON.stringify([mine]));
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	const raw = (dex: string, selected: string[], incAttr: string | null, decAttr: string | null) => ({
		dex,
		name: "x",
		nickname: "x",
		level: 60,
		levelReal: 60,
		selected,
		incAttr,
		decAttr,
		ingChoice2: "a",
		ingChoice3: "a",
	});
	const json = JSON.stringify({
		version: 1,
		entries: [
			// Mine, evolved, before a seed raised its Helping Speed.
			raw("#006", ["speedS", "ingS"], "H", "E"),
			raw("#009", ["skillS", "invS"], "S", "V"),
		],
	});
	const input = dialog.getByLabelText("Choose box file", { selector: "input" });
	fireEvent.change(input, { target: { files: [new File([json], "export.json", { type: "application/json" })] } });
	await waitFor(() => expect(dialog.getByText("2 Pokémon in the file: 1 new, 1 already in your box.")).toBeTruthy());
	fireEvent.click(dialog.getByText("Add 1 Pokémon"));
	expect(dialog.getByText("Added 1 Pokémon to your box.")).toBeTruthy();
	const saved: BoxEntry[] = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]");
	expect(saved[0]).toEqual(mine);
	expect(saved.slice(1)).toMatchObject([{ pokemonName: "Blastoise", level: 60, nature: "Gentle" }]);
	expect(saved[1].id).toMatch(/./);

	fireEvent.change(input, { target: { files: [new File(["{}"], "other.json")] } });
	await waitFor(() => expect(dialog.getByText("This file isn't an iqdooh.top box export.")).toBeTruthy());
});

test("picks an A/B/C ingredient combination slot by slot, by icon", () => {
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	expect(dialog.getByText("Pick a Pokémon first")).toBeTruthy();
	// Charizard: Bean Sausage / Warming Ginger / Fiery Herb.
	fireEvent.change(dialog.getByPlaceholderText("Type to search"), { target: { value: "Charizard" } });
	const slot = (level: number) => within(dialog.getByRole("radiogroup", { name: `Lv${level} ingredient` }));
	const options = (level: number) => slot(level).getAllByRole("radio").map((r) => r.getAttribute("aria-label"));
	expect(options(1)).toEqual(["Bean Sausage ×2"]);
	expect(options(30)).toEqual([expect.stringMatching(/^Bean Sausage ×\d$/), expect.stringMatching(/^Warming Ginger ×\d$/)]);
	expect(options(60)).toHaveLength(3);
	expect(options(60)[2]).toMatch(/^Fiery Herb ×\d$/);
	fireEvent.click(slot(30).getAllByRole("radio")[1]);
	fireEvent.click(slot(60).getAllByRole("radio")[2]);
	expect(slot(60).getAllByRole("radio")[2].getAttribute("aria-checked")).toBe("true");
	fireEvent.click(dialog.getByText("Add to box"));
	const [saved] = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]");
	expect(saved).toMatchObject({ pokemonName: "Charizard", ingredient: "ABC" });
});

test("adds a Mew with its own ingredient per slot and its learned skill, unrated", () => {
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	fireEvent.change(dialog.getByPlaceholderText("Type to search"), { target: { value: "Mew" } });
	// A row of ingredient icons per slot instead of the A/B/C combination; Slowpoke Tail only at Lv60.
	expect(dialog.queryByText(/^AAA —/)).toBeNull();
	const slot = (level: number) => within(dialog.getByRole("radiogroup", { name: `Lv${level} ingredient` }));
	const options = (level: number) => slot(level).getAllByRole("radio").map((r) => r.getAttribute("aria-label"));
	expect(options(60)).toContain("Slowpoke Tail ×2");
	expect(options(1)).not.toContain("Slowpoke Tail ×2");
	// At Lv30 (the form's default) the Lv60 slot isn't reached: not chosen yet, unless picked.
	expect(options(30)).not.toContain("Not yet (slot not reached)");
	expect(slot(60).getByRole("radio", { name: "Not yet (slot not reached)" }).getAttribute("aria-checked")).toBe("true");
	expect(slot(1).getByRole("radio", { name: "Fancy Egg ×2" }).getAttribute("aria-checked")).toBe("true");
	// Mew's Lv30 slot always has one, even below Lv30.
	fireEvent.change(dialog.getByLabelText("Level"), { target: { value: "25" } });
	expect(options(30)).not.toContain("Not yet (slot not reached)");
	expect(slot(30).getByRole("radio", { name: "Fiery Herb ×4" }).getAttribute("aria-checked")).toBe("true");
	fireEvent.change(dialog.getByLabelText("Level"), { target: { value: "30" } });
	fireEvent.click(slot(30).getByRole("radio", { name: "Greengrass Soybeans ×5" }));
	fireEvent.click(slot(60).getByRole("radio", { name: "Slowpoke Tail ×2" }));
	fireEvent.change(dialog.getByLabelText(/Learned skill/), { target: { value: "Tasty Chance S" } });
	// Its nature is always neutral: nothing to pick.
	expect(dialog.getByText("Always neutral for this Pokémon (no effects)")).toBeTruthy();
	fireEvent.click(dialog.getByText("Add to box"));
	const [saved] = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]");
	expect(saved).toMatchObject({
		pokemonName: "Mew",
		nature: "Serious",
		versatileSkill: "Tasty Chance S",
		mythIngredients: ["egg", "soy", "tail"],
	});
	const row = screen.getByText("Mew").closest("tr") as HTMLElement;
	expect([...row.querySelectorAll(".ing-icons .ing-icon")].map((i) => i.getAttribute("alt"))).toEqual([
		"Fancy Egg",
		"Greengrass Soybeans",
		"Slowpoke Tail",
	]);
});

test("Darkrai picks its ingredients too, keeps its own skill, and leaves slots it hasn't reached empty", () => {
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	fireEvent.change(dialog.getByPlaceholderText("Type to search"), { target: { value: "Darkrai" } });
	fireEvent.change(dialog.getByLabelText("Level"), { target: { value: "27" } });
	const slot = (level: number) => within(dialog.getByRole("radiogroup", { name: `Lv${level} ingredient` }));
	expect(slot(30).getByRole("radio", { name: "Not yet (slot not reached)" }).getAttribute("aria-checked")).toBe("true");
	expect(slot(1).queryByRole("radio", { name: "Not yet (slot not reached)" })).toBeNull();
	expect(dialog.queryByLabelText(/Learned skill/)).toBeNull();
	fireEvent.click(dialog.getByText("Add to box"));
	const [saved] = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]");
	expect(saved.mythIngredients).toEqual(["sausage", null, null]);
	expect(saved.versatileSkill).toBeUndefined();
	const row = screen.getByText("Darkrai").closest("tr") as HTMLElement;
	expect([...row.querySelectorAll(".ing-icons .ing-icon")].map((i) => i.getAttribute("alt"))).toEqual(["Bean Sausage"]);
});

test("doesn't offer to keep the form of a Pokémon that's better evolved, or can't evolve", () => {
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	for (const name of ["Bulbasaur", "Blissey"]) {
		fireEvent.change(dialog.getByPlaceholderText("Type to search"), { target: { value: name } });
		fireEvent.change(dialog.getByLabelText(/Good-Night Ribbon/), { target: { value: "4" } });
		expect(dialog.queryByLabelText(/Keep as/)).toBeNull();
	}
});

test("adds a Pokémon from the pop-up the Add Pokémon button opens", () => {
	render(<App />);
	// The screenshot import and the form only appear in the pop-up.
	expect(screen.queryByPlaceholderText("Type to search")).toBeNull();
	expect(screen.queryByRole("dialog")).toBeNull();
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const dialog = within(screen.getByRole("dialog", { name: "Add Pokémon" }));
	expect(dialog.getByText("Import from screenshots")).toBeTruthy();
	fireEvent.change(dialog.getByPlaceholderText("Type to search"), { target: { value: "Sandslash" } });
	fireEvent.click(dialog.getByText("Add to box"));
	expect(screen.getByText("Box (1)")).toBeTruthy();
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].pokemonName).toBe("Sandslash");
	// Adding closes it.
	expect(screen.queryByRole("dialog")).toBeNull();

	// Cancel, Esc and the close button close it without adding anything.
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	fireEvent.click(screen.getByText("Cancel"));
	expect(screen.queryByRole("dialog")).toBeNull();
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	fireEvent.keyDown(document, { key: "Escape" });
	expect(screen.queryByRole("dialog")).toBeNull();
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	fireEvent.click(screen.getByLabelText("Close"));
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(screen.getByText("Box (1)")).toBeTruthy();

	// The button is in the tab bar, last; from a solver tab it goes to the Box tab and opens the pop-up.
	const nav = document.querySelector("nav") as HTMLElement;
	// Shown as "+ Add" on phones (CSS picks one of the two labels).
	expect([...nav.querySelectorAll("button")].at(-1)?.querySelector(".label-long")?.textContent).toBe("+ Add Pokémon");
	fireEvent.click(screen.getByText("Energy solver"));
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	expect(screen.getByRole("dialog", { name: "Add Pokémon" })).toBeTruthy();
	expect(section("Your box")).toBeTruthy();
});

test("the edit button opens the pop-up with the Pokémon, without the screenshot import", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("sandslash", "Sandslash", "ABC", 6)]));
	render(<App />);
	fireEvent.click(screen.getByLabelText("Edit"));
	const dialog = within(screen.getByRole("dialog", { name: "Edit Pokémon" }));
	expect((dialog.getByPlaceholderText("Type to search") as HTMLInputElement).value).toBe("Sandslash");
	expect(dialog.queryByText("Import from screenshots")).toBeNull();
	fireEvent.change(dialog.getByLabelText("Level"), { target: { value: "65" } });
	fireEvent.click(dialog.getByText("Save changes"));
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].level).toBe(65);
});

test("key level buttons set the level and the number box still accepts any level", () => {
	render(<App />);
	fireEvent.click(screen.getByText("+ Add Pokémon"));
	const form = within(section("Add Pokémon"));
	const level = form.getByLabelText("Level") as HTMLInputElement;
	fireEvent.click(form.getByRole("button", { name: "60" }));
	expect(level.value).toBe("60");
	expect(form.getByRole("button", { name: "60" }).getAttribute("aria-pressed")).toBe("true");
	fireEvent.change(level, { target: { value: "61" } });
	expect(level.value).toBe("61");
	fireEvent.click(form.getByRole("button", { name: "80" }));
	expect(level.value).toBe("80");
});

test("inventory limit, camp ticket and energy settings are saved", () => {
	render(<App />);
	const limit = screen.getByLabelText(/Inventory limit/) as HTMLInputElement;
	const ticket = screen.getByLabelText(/Good Camp Ticket/) as HTMLInputElement;
	const energy = screen.getByLabelText(/^Energy/) as HTMLSelectElement;
	expect(limit.checked).toBe(true);
	expect(ticket.checked).toBe(false);
	expect(energy.value).toBe("full");
	const sleep = screen.getByLabelText(/Sleep score/) as HTMLInputElement;
	expect(sleep.value).toBe("0");
	fireEvent.change(sleep, { target: { value: "85" } });
	fireEvent.click(limit);
	fireEvent.click(ticket);
	fireEvent.change(energy, { target: { value: "simulated" } });
	expect(JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}")).toEqual({
		inventoryLimit: false,
		campTicket: true,
		energy: "simulated",
		sleepScore: 85,
		eventBonus: "default",
		ratingLevel: 60,
		judgeFavorite: true,
	});
});

test("Energy solver: with simulated energy, a healer's healing is counted for the whole team", () => {
	const box = [
		entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
		entry("meow", "Meowscarada", "AAA"),
		entry("drag", "Dragonite", "ABB"),
		entry("spirit", "Spiritomb", "AAA"),
		entry("sylveon", "Sylveon", "AAA", 6),
	];
	localStorage.setItem("pscalc.box.v1", JSON.stringify(box));
	localStorage.setItem("pscalc.yieldOptions", JSON.stringify({ inventoryLimit: true, campTicket: false, energy: "simulated", sleepScore: 100 }));
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	const team = section("Best team");
	expect(team.textContent).toMatch(/healers restore about \d+ energy per member per day/);
	expect(rowOf(team, "Sylveon").textContent).toContain("Healer");
	const berries = (label: string) => {
		const cells = [...rowOf(section("Best team"), label).querySelectorAll("td")];
		return Number((cells[cells.length - 5].textContent ?? "").replace(/,/g, ""));
	};
	const healedGourgeist = berries("Gourgeist");
	// Excluding Sylveon leaves the others unhealed: Gourgeist's berries drop.
	fireEvent.click(within(rowOf(team, "Sylveon")).getByLabelText("Exclude"));
	expect(section("Best team").textContent).toContain("No healer on this team");
	expect(berries("Gourgeist")).toBeLessThan(healedGourgeist);
});

test("Extra Tasty: a Tasty Chance Pokémon on the bench shows slot-equivalents for Mon–Sat and Sunday", () => {
	renderSolver([
		entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
		entry("meow", "Meowscarada", "AAA"),
		entry("drag", "Dragonite", "ABB"),
		entry("spirit", "Spiritomb", "AAA"),
		entry("amoon", "Amoonguss", "AAA"),
		entry("swampert", "Swampert", "AAA", 6),
	]);
	expect(section("Current team").textContent).toMatch(/Extra Tasty chance: Mon–Sat 10% .* Sunday 30%/);
	const cells = rowOf(section("Bench"), "Swampert").querySelectorAll("td");
	const tastyCell = cells[cells.length - 3].textContent ?? "";
	const [weekday, sunday] = tastyCell.split("/").map((x) => Number(x.trim().replace("+", "")));
	expect(weekday).toBeGreaterThan(0);
	expect(sunday).toBeGreaterThan(weekday);

	// On the team it raises the team's Extra Tasty chance.
	fireEvent.click(within(rowOf(section("Bench"), "Swampert")).getByLabelText("To team"));
	expect(section("Current team").textContent).not.toMatch(/Mon–Sat 10% /);
});

test("pot size check shows Mon–Sat and doubled Sunday pot", () => {
	localStorage.setItem("pscalc.potSize", JSON.stringify(69));
	renderSolver([entry("spirit", "Spiritomb", "AAA")]);
	const text = screen.getByText(/Pot size needed/).textContent ?? "";
	expect(text).toContain("Mon–Sat 69");
	expect(text).toContain("Sunday 138");
	expect(text).toContain("fits on Sunday");
	const pot = screen.getByLabelText("Your pot size") as HTMLInputElement;
	expect([pot.min, pot.step]).toEqual(["15", "3"]); // the arrows step between real pot sizes
});

test("Energy solver: uses at most 5 slots for the shared dish and re-optimises on Exclude", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			entry("sandslash", "Sandslash", "ABC", 6),
			entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
			entry("gourgeist2", "Gourgeist (Jumbo)", "AAA"),
			entry("meow", "Meowscarada", "AAA"),
			entry("meow2", "Meowscarada", "AAA"),
			entry("drag", "Dragonite", "ABB"),
			entry("spirit", "Spiritomb", "AAA"),
			entry("amoon", "Amoonguss", "AAA"),
			entry("quag", "Quagsire", "AAA"),
			entry("raichu", "Raichu", "AAA", 6),
		]),
	);
	localStorage.setItem("pscalc.energySettings", JSON.stringify({ favorites: "none", fieldBonus: 0, recipeLevel: 30 }));
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	expect(screen.getByText(/Pot size needed/).textContent).toContain("95"); // same dish as the slot solver

	const team = section("Best team");
	expect(team.textContent).toMatch(/[\d,]+ strength \/ day/);
	const rows = () => [...section("Best team").querySelectorAll("tbody tr:not(.total)")];
	const slotsUsed = rows().reduce((a, r) => {
		const cells = r.querySelectorAll("td");
		return a + Number(cells[cells.length - 3].textContent);
	}, 0);
	expect(slotsUsed).toBeLessThanOrEqual(5.02);
	expect(slotsUsed).toBeGreaterThan(4.9);
	expect(team.textContent).toMatch(/\d\.\d\d \/ 5 slots · \d+ Pokémon/);
	expect(rows().length + section("Bench").querySelectorAll("tbody tr").length).toBe(10);
	const total = () => Number((section("Best team").textContent?.match(/([\d,]+) strength \/ day/)?.[1] ?? "").replace(/,/g, ""));
	const before = total();

	// Excluding a member can only lower the total, and it moves to the bench.
	const first = rows()[0].querySelector("td:not(.icon-cell)")?.textContent ?? "";
	expect(first).not.toBe("");
	fireEvent.click(within(rows()[0] as HTMLElement).getByLabelText("Exclude"));
	expect(total()).toBeLessThanOrEqual(before);
	expect(rowOf(section("Bench"), first).textContent).toContain("excluded");
	// No favorites name no island, so no Snorlax rank.
	expect(section("Best team").querySelector(".week-rank")).toBeNull();
});

test("Energy solver: Snorlax's rank by Sunday on the island setting's field", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("drag", "Dragonite", "ABB"), entry("spirit", "Spiritomb", "AAA")]));
	localStorage.setItem(
		"pscalc.energySettings",
		JSON.stringify({ favorites: ["poison", "bug", "dragon"], fieldBonus: 0, recipeLevel: 30 }),
	);
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	const rank = section("Best team").querySelector(".week-rank") as HTMLElement;
	// A badge in front of the strength: the rank tier's ball (the rank spelled out as its alt text) and the number.
	expect(rank.nextElementSibling?.textContent).toMatch(/^[\d,]+ strength \/ day$/);
	const ball = within(rank).getByRole("img") as HTMLImageElement;
	const [, number] = ball.alt.match(/^(?:Basic|Great|Ultra|Master) (\d+)$/) ?? [];
	expect(rank.querySelector(".rank-number")?.textContent).toBe(number);
	expect(ball.getAttribute("src")).toMatch(/(basic|great|ultra|master)\.png$/);
	expect(rank.getAttribute("title")).toMatch(/^Snorlax's rank by Sunday on Amber Canyon, with this team all week: [\d,]+ strength/);
});

test("Energy solver: Expert Mode islands in the island setting, with the main berry and the expert effect", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("drag", "Dragonite", "ABB"), entry("spirit", "Spiritomb", "AAA")]));
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	const island = screen.getByLabelText(/Favorite berries/) as HTMLSelectElement;
	const saved = () => JSON.parse(localStorage.getItem("pscalc.energySettings") ?? "{}");

	fireEvent.change(island, { target: { value: "expert8" } });
	expect(island.selectedOptions[0].textContent).toBe("Cyan Beach (Expert) (Water, Fairy, Flying)");
	expect(saved()).toMatchObject({ favorites: ["water", "fairy", "flying"], expert: { field: 8, effect: "berry" } });
	// The main berry is one of Cyan Beach's three, and goes first.
	const main = screen.getByLabelText("Main berry") as HTMLSelectElement;
	expect([...main.options].map((o) => o.value)).toEqual(["water", "fairy", "flying"]);
	fireEvent.change(main, { target: { value: "flying" } });
	expect(saved().favorites).toEqual(["flying", "water", "fairy"]);
	fireEvent.change(screen.getByLabelText("Expert effect"), { target: { value: "skill" } });
	expect(saved().expert).toEqual({ field: 8, effect: "skill" });
	expect(section("Best team").querySelector(".week-rank")?.getAttribute("title")).toMatch(/^Snorlax's rank by Sunday on Cyan Beach \(Expert\)/);

	// Greengrass Isle (Expert): three berries of any type, the first the main berry; the effect is kept.
	fireEvent.change(island, { target: { value: "expert7" } });
	expect(saved().expert).toEqual({ field: 7, effect: "skill" });
	expect(screen.getByLabelText("Sub berry 2")).toBeTruthy();

	// Another island leaves Expert Mode.
	fireEvent.change(island, { target: { value: "island0" } });
	expect(saved().expert).toBeUndefined();
	expect(screen.queryByLabelText("Expert effect")).toBeNull();
});

test("Energy solver: each island keeps its own island bonus", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("spirit", "Spiritomb", "AAA")]));
	localStorage.setItem("pscalc.energySettings", JSON.stringify({ favorites: "none", fieldBonus: 0, recipeLevel: 30 }));
	const { unmount } = render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	const island = () => screen.getByLabelText(/Favorite berries/) as HTMLSelectElement;
	const bonus = () => screen.getByLabelText(/Island bonus/) as HTMLInputElement;

	fireEvent.change(island(), { target: { value: "island1" } });
	fireEvent.change(bonus(), { target: { value: "45" } });
	// An island not visited yet starts from the bonus shown.
	fireEvent.change(island(), { target: { value: "expert8" } });
	expect(bonus().value).toBe("45");
	fireEvent.change(bonus(), { target: { value: "80" } });
	fireEvent.change(island(), { target: { value: "island1" } });
	expect(bonus().value).toBe("45");
	fireEvent.change(island(), { target: { value: "expert8" } });
	expect(bonus().value).toBe("80");

	// Kept across visits.
	unmount();
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	expect(bonus().value).toBe("80");
	fireEvent.change(island(), { target: { value: "island1" } });
	expect(bonus().value).toBe("45");
	expect(JSON.parse(localStorage.getItem("pscalc.energySettings") ?? "{}").fieldBonus).toBe(45);
});

test("Energy solver: recipe level buttons and arrows", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("spirit", "Spiritomb", "AAA")]));
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	const input = screen.getByLabelText("Recipe level") as HTMLInputElement;
	// The level scaling control has buttons with the same numbers; use the recipe level field's.
	const field = within(input.closest(".field") as HTMLElement);
	expect(input.value).toBe("1");
	fireEvent.click(field.getByText("50"));
	expect(input.value).toBe("50");
	expect(field.getByText("50").getAttribute("aria-pressed")).toBe("true");
	fireEvent.click(screen.getByLabelText("Recipe level up"));
	expect(input.value).toBe("51");
	fireEvent.click(screen.getByLabelText("Recipe level down"));
	fireEvent.click(screen.getByLabelText("Recipe level down"));
	expect(input.value).toBe("49");
	fireEvent.click(field.getByText("70"));
	expect((screen.getByLabelText("Recipe level up") as HTMLButtonElement).disabled).toBe(true);
	expect(JSON.parse(localStorage.getItem("pscalc.energySettings") ?? "{}").recipeLevel).toBe(70);
});

test("Energy solver: swap partner suggests a bonus threshold for Dedenne vs Sceptile", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
			entry("meow", "Meowscarada", "AAA"),
			entry("drag", "Dragonite", "ABB"),
			entry("spirit", "Spiritomb", "AAA"),
			entry("dedenne", "Dedenne", "AAA", 6),
			entry("sceptile", "Sceptile", "AAA", 6),
		]),
	);
	localStorage.setItem("pscalc.energySettings", JSON.stringify({ favorites: "none", fieldBonus: 0, recipeLevel: 50 }));
	render(<App />);
	fireEvent.click(screen.getByText("Energy solver"));
	const card = section("Swap partner");
	const tastyButton = within(card).getByLabelText("Extra Tasty Pokémon");
	expect(tastyButton.textContent).toMatch(/^Dedenne Lv60/);
	// The dropdowns show the same icons as elsewhere.
	expect(tastyButton.querySelector(".ing-icons img")).toBeTruthy();
	expect(tastyButton.querySelector("img.poke-icon")?.getAttribute("src")).toMatch(/dedenne/);
	// The default partner is the one giving the best result; pick Sceptile to compare with the berry Pokémon.
	fireEvent.click(within(card).getByLabelText(/Partner/));
	fireEvent.click(within(card).getByRole("option", { name: /^Sceptile/ }));
	expect(within(section("Swap partner")).getByLabelText(/Partner/).textContent).toMatch(/^Sceptile/);
	const card2 = section("Swap partner");
	expect(card2.textContent).toMatch(/Dedenne[^,]* while chance ≤ \d+% \(Sun \d+%\), otherwise Sceptile|Always/);
	expect(card2.textContent).toMatch(/[+−±][\d,]+ vs\. the best team/);
	// Names in the explanation carry ingredient icons instead of "AAA"-style letters.
	const rule = card2.querySelector("p strong");
	expect(rule?.querySelector(".inline-entry .ing-icons img")).toBeTruthy();
	expect(rule?.querySelector(".inline-entry img.poke-icon")).toBeTruthy();
	expect(rule?.textContent).not.toMatch(/\b[ABC]{3}\b/);
	expect(card2.querySelectorAll("details tbody tr").length).toBeGreaterThan(2);
});

test("language: Traditional Chinese UI and game terms, typing a Chinese Pokémon name, and switching back", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([{ ...entry("sandslash", "Sandslash", "ABC", 6), nature: "Adamant", subSkills: { lv10: "Helping Speed M" } }]),
	);
	render(<App />);
	fireEvent.change(screen.getByLabelText(/Language/), { target: { value: "zh-TW" } });
	expect(localStorage.getItem("pscalc.lang")).toBe('"zh-TW"');
	expect(screen.getByText("能量最佳化")).toBeTruthy();
	expect(screen.getByText("名額最佳化")).toBeTruthy();

	// Box table: Pokémon and nature names come from pokesleep-tool's translations.
	const boxTable = section("你的寶可夢盒");
	expect(boxTable.textContent).toContain("穿山王");
	expect(boxTable.textContent).toContain("固執");
	// Subskills are icons named (in Chinese) by their alt text and tooltip.
	expect(boxTable.querySelector('.subskill-icon[aria-label="幫忙速度M"]')).toBeTruthy();

	// Typing a Chinese name selects the Pokémon.
	fireEvent.click(screen.getByText("＋ 新增寶可夢"));
	fireEvent.change(screen.getByPlaceholderText("輸入以搜尋"), { target: { value: "咚咚鼠" } });
	fireEvent.click(screen.getByText("加入寶可夢盒"));
	const saved = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]") as BoxEntry[];
	expect(saved.map((e) => e.pokemonName)).toEqual(["Sandslash", "Dedenne"]);

	// Energy solver: ingredient names and labels in Chinese.
	fireEvent.click(screen.getByText("能量最佳化"));
	expect(section("最佳隊伍").textContent).toMatch(/每日 [\d,]+ 能量/);
	expect(section("料理").textContent).toContain("所需鍋子容量");
	// Recipe names in Chinese too (the default dish is "Scald" Chunky Salad).
	expect(within(section("料理")).getByLabelText(/食譜/).getAttribute("title")).toBe(
		"大塊滿滿熱水沙拉・能量 25,356・鍋 95",
	);

	fireEvent.change(screen.getByLabelText(/語言/), { target: { value: "en" } });
	expect(screen.getByText("Energy solver")).toBeTruthy();
	expect(section("Best team").textContent).toMatch(/[\d,]+ strength \/ day/);
});

test("language: Japanese UI and game terms, typing a Japanese Pokémon name", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([{ ...entry("sandslash", "Sandslash", "ABC", 6), nature: "Adamant", subSkills: { lv10: "Helping Speed M" } }]),
	);
	render(<App />);
	fireEvent.change(screen.getByLabelText(/Language/), { target: { value: "ja" } });
	expect(localStorage.getItem("pscalc.lang")).toBe('"ja"');
	expect(document.documentElement.lang).toBe("ja");
	expect(screen.getByText("エナジー計算")).toBeTruthy();

	// Pokémon, nature and subskill names from pokesleep-tool's Japanese translations.
	const boxTable = section("ボックス");
	expect(boxTable.textContent).toContain("サンドパン");
	expect(boxTable.textContent).toContain("いじっぱり");
	expect(boxTable.querySelector('.subskill-icon[aria-label="おてつだいスピードM"]')).toBeTruthy();

	// Typing a Japanese name selects the Pokémon.
	fireEvent.click(screen.getByText("+ ポケモンを追加"));
	fireEvent.change(screen.getByPlaceholderText("入力して検索"), { target: { value: "デデンネ" } });
	fireEvent.click(screen.getByText("ボックスに追加"));
	const saved = JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]") as BoxEntry[];
	expect(saved.map((e) => e.pokemonName)).toEqual(["Sandslash", "Dedenne"]);

	// Energy solver: labels and the recipe name in Japanese.
	fireEvent.click(screen.getByText("エナジー計算"));
	expect(section("最適なチーム").textContent).toMatch(/1日 [\d,]+ エナジー/);
	expect(within(section("料理")).getByLabelText(/レシピ/).getAttribute("title")).toBe(
		"ごろごろねっとうサラダ · エナジー 25,356 · 鍋 95",
	);
	fireEvent.change(screen.getByLabelText(/言語/), { target: { value: "en" } });
});

test("Box can be sorted by order added, Pokédex number, level and name", () => {
	const at = (e: BoxEntry, level: number): BoxEntry => ({ ...e, level });
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			at(entry("drag", "Dragonite", "AAA"), 30),
			at(entry("bulba", "Bulbasaur", "AAA"), 10),
			at(entry("pika", "Pikachu", "AAA"), 50),
		]),
	);
	render(<App />);
	const box = section("Your box");
	const order = () => [...box.querySelectorAll("tbody tr")].map((r) => r.querySelector("td:not(.icon-cell)")?.textContent);
	const sortBy = within(box).getByLabelText("Sort by");

	expect(order()).toEqual(["Dragonite", "Bulbasaur", "Pikachu"]);
	// Ingredients are icons under the name, not a column of letters.
	expect([...box.querySelectorAll("thead th")].map((th) => th.textContent)).not.toContain("Ingredients");
	expect(box.querySelectorAll("tbody tr")[0].querySelectorAll(".ing-icons img")).toHaveLength(3);
	// Each row starts with the Pokémon's icon.
	const icons = [...box.querySelectorAll("tbody tr td.icon-cell img")].map((img) => img.getAttribute("src"));
	expect(icons).toHaveLength(3);
	expect(icons[0]).toMatch(/dragonite/);
	fireEvent.change(sortBy, { target: { value: "dex" } });
	expect(order()).toEqual(["Bulbasaur", "Pikachu", "Dragonite"]);
	fireEvent.change(sortBy, { target: { value: "level" } });
	expect(order()).toEqual(["Pikachu", "Dragonite", "Bulbasaur"]);
	fireEvent.click(within(box).getByLabelText("Reverse order"));
	expect(order()).toEqual(["Bulbasaur", "Dragonite", "Pikachu"]);
	fireEvent.change(sortBy, { target: { value: "name" } });
	expect(order()).toEqual(["Bulbasaur", "Dragonite", "Pikachu"]);
	// The choice is remembered.
	expect(JSON.parse(localStorage.getItem("pscalc.boxSort") ?? "{}")).toEqual({ by: "name", reversed: false });
});

test("Box shows each Pokémon's rating for its role and can be sorted by it", async () => {
	const subs = (...names: SubSkillType[]) => Object.fromEntries(names.map((n, i) => [["lv10", "lv25", "lv50"][i], n]));
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			{ ...entry("weak", "Sceptile", "AAA"), nickname: "Weak", nature: "Quiet" },
			{ ...entry("strong", "Sceptile", "AAA"), nickname: "Strong", nature: "Adamant", subSkills: subs("Helping Speed M", "Berry Finding S", "Skill Trigger M") },
			{ ...entry("chansey", "Chansey", "AAA"), subSkills: subs("Ingredient Finder M", "Helping Speed M") },
		]),
	);
	render(<App />);
	const box = section("Your box");
	await waitFor(() => expect(within(box).queryByText("Rarity…")).toBeNull());
	const cell = (label: string) => rowOf(box, label).querySelector(".rating") as HTMLElement;
	// Grade, rank among random rolls (a strength Pokémon's with the first two subskills gold), odds of a better
	// roll, and what it's rated for; the cell keeps the odds short, the tooltip says they're among gold rolls.
	expect(cell("Strong").textContent).toMatch(/^[SABCD] Top [\d.]+%(1 in [\d,]+ rolls is better|[\d.]+% of rolls are better)Strength/);
	expect(cell("Strong").getAttribute("title")).toMatch(/rolls with 2 gold/);
	expect(cell("Strong").getAttribute("title")).toContain("Rolls have gold first two subskills");
	expect(cell("Strong").getAttribute("title")).toContain("Berries count as a favorite (×2) whatever this week's favorites are");
	expect(cell("Chansey").getAttribute("title")).not.toContain("Berries count as a favorite");
	expect(cell("Chansey").textContent).not.toContain("gold");
	// Ingredients specialists are ranked for their best ingredient, against any ingredient combination.
	expect(cell("Chansey").textContent).toContain("Fancy Egg + skill");
	expect(cell("Chansey").textContent).not.toContain("skill as");
	expect(cell("Chansey").getAttribute("title")).toMatch(/Ranked for its best ingredient, Fancy Egg, against rolls of any ingredient combination that has it \(best for it: A[AB][ABC]\)/);
	expect(cell("Strong").getAttribute("title")).toMatch(/random rolls of this Pokémon at Lv60 \(any nature and 3 subskills[^]*% of the best nature and subskills/);
	const top = (row: Element) => Number(row.querySelector(".rating")?.textContent?.match(/Top ([\d.]+)%/)?.[1]);
	expect(top(rowOf(box, "Strong"))).toBeLessThan(top(rowOf(box, "Weak")));

	// The cross-species rank sits next to the rarity, and can be sorted by.
	const rank = (label: string) => rowOf(box, label).querySelector(".rank") as HTMLElement;
	expect(rank("Strong").textContent).toMatch(/^[SABCD] Top [\d.<]+%Strength: \w+$/);
	// A hybrid: ranked for an ingredient with its skill, and how many standard specialists' work it does.
	expect(rank("Chansey").textContent).toMatch(/^[SABCD] Top [\d.<]+%.+ \+ skill≈ [\d.]+ slots$/);
	expect(rank("Chansey").getAttribute("title")).toMatch(/of a standard \w+ · Energy for Everyone S: \d+% of a standard Gardevoir\n= [\d.]+ slots of work/);
	fireEvent.change(within(box).getByLabelText("Sort by"), { target: { value: "rank" } });
	const rankTop = (row: Element) => Number(row.querySelector(".rank")?.textContent?.match(/Top ([\d.]+)%/)?.[1] ?? 0);
	const byRank = [...box.querySelectorAll("tbody tr")].map(rankTop);
	expect(byRank).toEqual([...byRank].sort((a, b) => a - b));

	fireEvent.change(within(box).getByLabelText("Sort by"), { target: { value: "rating" } });
	const order = [...box.querySelectorAll("tbody tr")].map(top);
	expect(order).toEqual([...order].sort((a, b) => a - b));
});

test("Judge berries as favorites: on by default; off, Rarity and Rank use the favorites set (synced like the other settings)", async () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([{ ...entry("raichu", "Raichu", "AAA"), nickname: "Sparky", nature: "Adamant" }]));
	render(<App />);
	const box = section("Your box");
	const toggle = screen.getByLabelText(/Judge berries as favorites/) as HTMLInputElement;
	expect(toggle.checked).toBe(true);
	const cell = () => rowOf(box, "Sparky").querySelector(".rating") as HTMLElement;
	await waitFor(() => expect(cell().getAttribute("title")).toContain("Berries count as a favorite"));
	fireEvent.click(toggle);
	expect(JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}").judgeFavorite).toBe(false);
	await waitFor(() => expect(cell().getAttribute("title") ?? "").not.toContain("Berries count as a favorite"));
	await waitFor(() => expect(cell().textContent).toMatch(/^[SABCD] Top/));
});

test("Helping Bonus teammates: 0 by default; set, Rarity judges with them and says so (synced like the other settings)", async () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([{ ...entry("raichu", "Raichu", "AAA"), nickname: "Sparky", nature: "Adamant" }]));
	render(<App />);
	const box = section("Your box");
	const group = screen.getByRole("group", { name: "Helping Bonus teammates" });
	expect(within(group).getByRole("button", { name: "0" }).getAttribute("aria-pressed")).toBe("true");
	const cell = () => rowOf(box, "Sparky").querySelector(".rating") as HTMLElement;
	await waitFor(() => expect(cell().getAttribute("title")).toContain("(+21% of this"));
	expect(cell().getAttribute("title")).not.toContain("teammates with Helping Bonus");
	fireEvent.click(within(group).getByRole("button", { name: "3" }));
	expect(JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}").ratingHelpers).toBe(3);
	expect(within(group).getByRole("button", { name: "3" }).getAttribute("aria-pressed")).toBe("true");
	await waitFor(() => expect(cell().getAttribute("title")).toContain("Judged with 3 teammates with Helping Bonus"));
	expect(cell().getAttribute("title")).toContain("(+25% of this");
});

test("the Box's Productivity / day follows Judge berries as favorites (no favorites set: on, berries count double)", async () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([{ ...entry("raichu", "Raichu", "AAA"), nickname: "Sparky" }]));
	render(<App />);
	const box = section("Your box");
	const strength = () => rowOf(box, "Sparky").querySelector(".prod") as HTMLElement;
	const value = () => Number(strength().querySelector(".prod-full")?.textContent?.replace(/\D/g, ""));
	const on = value();
	expect(strength().getAttribute("title")).toContain("Its berries count as a favorite (×2)");
	fireEvent.click(screen.getByLabelText(/Judge berries as favorites/));
	const off = value();
	expect(strength().getAttribute("title")).not.toContain("count as a favorite");
	// Raichu's strength is mostly berries: well over 1.5× with them doubled.
	expect(on / off).toBeGreaterThan(1.5);
});

test("Max main skill counts every main skill at its maximum level, shown in the Box as own→max, and is saved", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([{ ...entry("raichu", "Raichu", "AAA", 2), nickname: "Sparky" }]));
	render(<App />);
	const skillCell = () => rowOf(section("Your box"), "Sparky").querySelectorAll("td")[3].textContent;
	expect(skillCell()).toBe("2");
	fireEvent.click(screen.getByLabelText(/Max main skill/));
	expect(skillCell()).toMatch(/^2→[3-9]$/);
	expect(JSON.parse(localStorage.getItem("pscalc.maxMainSkill") ?? "false")).toBe(true);
});

test("both solvers' bench lists show each Pokémon's cross-species rank, for the Pokémon as the solvers see it", async () => {
	localStorage.setItem("pscalc.finalEvolution", "true");
	renderSolver([
		entry("sandslash", "Sandslash", "ABC", 6),
		entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
		entry("meow", "Meowscarada", "AAA"),
		entry("drag", "Dragonite", "ABB"),
		entry("spirit", "Spiritomb", "AAA"),
		entry("amoon", "Amoonguss", "AAA"),
		entry("quag", "Quagsire", "AAA"),
		entry("charmander", "Charmander", "AAA"),
	]);
	const rankOf = (label: string) => rowOf(section("Bench"), label).querySelector(".rank")?.textContent ?? "";
	expect(within(section("Bench")).getByText("Rank")).toBeTruthy();
	// Evolved to Charizard for the solvers, and ranked as one against the best Pokémon for its ingredient.
	expect(rankOf("Charmander→Charizard")).toMatch(/^[SABCD] Top .*Ingredients: (Bean Sausage|Warming Ginger|Fiery Herb)$/);
	expect(rowOf(section("Bench"), "Charmander→Charizard").querySelector(".rank")?.getAttribute("title")).toMatch(
		/per day \((Bean Sausage|Warming Ginger|Fiery Herb)\); the median is [\d,.]+\.\nCompared with random rolls of (Tyranitar|Aggron|Dragonite|Charizard), the best in this category[^]*\nIngredient strength of everything it gathers: [\d,]+ per day\./,
	);

	fireEvent.click(screen.getByText("Energy solver"));
	expect(within(section("Bench")).getByText("Rank")).toBeTruthy();
	const benchRow = section("Bench").querySelector("tbody tr") as HTMLElement;
	expect(benchRow.querySelector(".rank")?.textContent).toMatch(/^[SABCD] Top /);
});

test("Box filters by type (icons) and by unlocked ingredient", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			{ ...entry("bulba", "Bulbasaur", "ABC"), level: 10 }, // honey (tomato, potato locked)
			{ ...entry("char", "Charmander", "AAB"), level: 30 }, // sausage, sausage (ginger locked)
			entry("pika", "Pikachu", "ABC"), // apple, ginger, egg
		]),
	);
	render(<App />);
	const box = section("Your box");
	const names = () => [...box.querySelectorAll("tbody tr")].map((r) => r.querySelector("td:not(.icon-cell)")?.textContent?.split(" ")[0]);
	const types = within(within(box).getByRole("group", { name: "Type" }));
	const ings = within(within(box).getByRole("group", { name: "Ingredients (unlocked)" }));
	expect(types.getAllByRole("button")).toHaveLength(19); // All + 18 types, each an icon
	expect(types.getByRole("button", { name: "Grass" }).querySelector("img.type-icon")).not.toBeNull();
	expect(names()).toEqual(["Bulbasaur", "Charmander", "Pikachu"]);

	// One click: only that type. More clicks add types; clicking again removes one.
	fireEvent.click(types.getByRole("button", { name: "Grass" }));
	expect(names()).toEqual(["Bulbasaur"]);
	expect(box.textContent).toContain("Showing 1 of 3 Pokémon.");
	fireEvent.click(types.getByRole("button", { name: "Fire" }));
	expect(names()).toEqual(["Bulbasaur", "Charmander"]);
	fireEvent.click(types.getByRole("button", { name: "Grass" }));
	expect(names()).toEqual(["Charmander"]);
	expect(JSON.parse(localStorage.getItem("pscalc.boxFilter") ?? "{}").types).toEqual(["fire"]);
	fireEvent.click(types.getByRole("button", { name: "All" }));
	expect(names()).toEqual(["Bulbasaur", "Charmander", "Pikachu"]);

	// Ingredient choices are only those unlocked in the box: no Tomato, Potato (locked on Bulbasaur).
	const choices = ings.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter(Boolean);
	expect(choices).not.toContain("Tasty Tomato");
	expect(choices).not.toContain("Soft Potato");
	fireEvent.click(ings.getByRole("button", { name: "Warming Ginger" }));
	expect(names()).toEqual(["Pikachu"]); // Charmander's Ginger slot isn't unlocked at Lv30
	fireEvent.click(ings.getByRole("button", { name: "Honey" }));
	expect(names()).toEqual(["Bulbasaur", "Pikachu"]);

	// Both filters together; nothing left shows a message.
	fireEvent.click(types.getByRole("button", { name: "Fire" }));
	expect(names()).toEqual([]);
	expect(box.textContent).toContain("No Pokémon match these filters.");
});

test("rarity and rank always judge the final form, even with Final evolution off", async () => {
	const subs = { lv10: "Ingredient Finder M", lv25: "Helping Speed M", lv50: "Inventory Up L" } as const;
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			// Charmander evolves twice: +2 main skill levels, so it matches the Charizard below once evolved.
			{ ...entry("charmander", "Charmander", "AAB", 1), nature: "Quiet", subSkills: subs },
			{ ...entry("charizard", "Charizard", "AAB", 3), nature: "Quiet", subSkills: subs },
		]),
	);
	render(<App />);
	const box = section("Your box");
	await waitFor(() => expect(within(box).queryByText("Rarity…")).toBeNull());
	const cells = (label: string) => {
		const row = rowOf(box, label);
		return [row.querySelector(".rating:not(.rank)")?.textContent, row.querySelector(".rank")?.textContent];
	};
	// The box itself still shows the Charmander (Final evolution is off).
	expect(rowOf(box, "Charmander").textContent).not.toContain("Charizard");
	expect(cells("Charmander")).toEqual(cells("Charizard"));
	expect(cells("Charmander")[1]).toMatch(/^[SABCD] Top /);
});

test("box shows subskills as icons, fading ones the Pokémon hasn't unlocked yet", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			{ ...entry("pika", "Pikachu", "AAA"), level: 20, subSkills: { lv10: "Helping Bonus", lv25: "Helping Speed M" } },
		]),
	);
	render(<App />);
	const icons = [...section("Your box").querySelectorAll("tbody .subskill-icon")];
	expect(icons.map((i) => i.getAttribute("title"))).toEqual(["Lv10 Helping Bonus", "Lv25 Helping Speed M"]);
	expect(icons.map((i) => i.classList.contains("locked"))).toEqual([false, true]);
});

test("solver labels tell identical Pokémon apart with subskill icons, not abbreviations", () => {
	const meow = (id: string, lv10: SubSkillType) => ({ ...entry(id, "Meowscarada", "AAA"), subSkills: { lv10 } });
	renderSolver([meow("m1", "Helping Bonus"), meow("m2", "Helping Speed M")]);
	const cells = [...document.querySelectorAll("section.card tbody td:not(.icon-cell)")].filter((td) =>
		td.textContent?.startsWith("Meowscarada Lv60"),
	);
	expect(cells).toHaveLength(2);
	for (const td of cells) {
		// The one with Helping Bonus is also tagged.
		expect(td.textContent).toMatch(/^Meowscarada Lv60 · Serious · (Helping Bonus)?$/);
		expect(td.querySelectorAll(".subskill-icon")).toHaveLength(1);
	}
	expect(cells.map((td) => td.querySelector(".subskill-icon")?.getAttribute("aria-label")).sort()).toEqual([
		"Helping Bonus",
		"Helping Speed M",
	]);
});

test("box shows the stats a nature raises and lowers under its name", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([{ ...entry("a", "Pikachu", "AAA"), nature: "Gentle" }, entry("b", "Bulbasaur", "AAA")]),
	);
	render(<App />);
	const rows = section("Your box").querySelectorAll("tbody tr");
	const effects = rows[0].querySelector(".nature-effects");
	expect(effects?.getAttribute("aria-label")).toBe("▲ Skill, ▼ Energy");
	expect(effects?.querySelectorAll("svg.stat-icon")).toHaveLength(2);
	// Neutral natures (Serious) have no effects to show.
	expect(rows[1].querySelector(".nature-effects")).toBeNull();
});

test("solver labels draw a nature's effects as icons, keeping the name only for neutral natures", () => {
	const meow = (id: string, nature: string) => ({ ...entry(id, "Meowscarada", "AAA"), nature });
	renderSolver([meow("m1", "Gentle"), meow("m2", "Hardy")]);
	const cells = [...document.querySelectorAll("section.card tbody td:not(.icon-cell)")].filter((td) =>
		td.textContent?.startsWith("Meowscarada Lv60"),
	);
	expect(cells).toHaveLength(2);
	const gentle = cells.find((td) => td.querySelector(".nature-effects"));
	expect(gentle?.querySelector(".nature-effects")?.getAttribute("aria-label")).toBe("Gentle: ▲ Skill, ▼ Energy");
	expect(gentle?.textContent).not.toContain("Gentle");
	expect(cells.find((td) => !td.querySelector(".nature-effects"))?.textContent).toContain("Hardy");
});

test("Replaces column shows the replaced Pokémon with icons instead of letters", () => {
	localStorage.setItem(
		"pscalc.teams",
		JSON.stringify({ scald_chunky_salad: ["gourgeist", "gourgeist2", "meow", "meow2", "drag", "spirit", "amoon", "quag"] }),
	);
	renderSolver([
		entry("sandslash", "Sandslash", "ABC", 6),
		entry("gourgeist", "Gourgeist (Jumbo)", "AAA"),
		entry("gourgeist2", "Gourgeist (Jumbo)", "AAA"),
		{ ...entry("meow", "Meowscarada", "AAA"), nature: "Gentle" },
		entry("meow2", "Meowscarada", "AAA"),
		entry("drag", "Dragonite", "ABB"),
		entry("spirit", "Spiritomb", "AAA"),
		entry("amoon", "Amoonguss", "AAA"),
		entry("quag", "Quagsire", "AAA"),
	]);
	const replaced = [...section("Bench").querySelectorAll(".replaced")];
	expect(replaced.length).toBeGreaterThan(0);
	for (const r of replaced) {
		expect(r.querySelector(".ing-icons img")).toBeTruthy();
		expect(r.querySelector("img.poke-icon")).toBeTruthy();
		expect(r.textContent).not.toMatch(/\b[ABC]{3}\b/);
		// The full text label is still there on hover.
		expect(r.getAttribute("title")).toMatch(/Lv60 [ABC]{3}/);
	}
});

test("level scaling: lower-level Pokémon count as the chosen level, the box marks it and keeps real levels", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([{ ...entry("bulba", "Bulbasaur", "ABC"), level: 10 }, entry("pika", "Pikachu", "AAA")]),
	);
	render(<App />);
	// Also on the Box tab: the level column shows the real and the scaled level.
	const boxRow = () => section("Your box").querySelectorAll("tbody tr")[0] as HTMLElement;
	fireEvent.click(within(screen.getByRole("group", { name: "Level scaling" })).getByText("60"));
	expect(boxRow().querySelectorAll("td")[2].textContent).toBe("10→60");
	expect(boxRow().querySelectorAll(".ing-icons .locked")).toHaveLength(0);
	fireEvent.click(within(screen.getByRole("group", { name: "Level scaling" })).getByText("Off"));
	expect(boxRow().querySelectorAll("td")[2].textContent).toBe("10");
	fireEvent.click(screen.getByText("Slot solver"));
	const nameCell = () =>
		[...document.querySelectorAll("section.card tbody td:not(.icon-cell)")].find((td) =>
			td.textContent?.startsWith("Bulbasaur"),
		) as HTMLElement;
	expect(nameCell().textContent).toMatch(/^Bulbasaur Lv10/);
	expect(nameCell().querySelectorAll(".ing-icons .locked")).toHaveLength(2);

	fireEvent.click(within(screen.getByRole("group", { name: "Level scaling" })).getByText("60"));
	expect(nameCell().textContent).toMatch(/^Bulbasaur Lv10→60/);
	expect(nameCell().querySelectorAll(".ing-icons .locked")).toHaveLength(0); // Lv30 and Lv60 slots unlocked
	// Pikachu is already Lv60: unchanged.
	expect(document.body.textContent).toContain("Pikachu Lv60");
	expect(document.body.textContent).not.toContain("Pikachu Lv60→");
	expect(JSON.parse(localStorage.getItem("pscalc.levelScale") ?? "null")).toBe(60);

	// The saved box itself is untouched.
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].level).toBe(10);

	// Off restores real levels.
	fireEvent.click(screen.getByText("Slot solver"));
	fireEvent.click(within(screen.getByRole("group", { name: "Level scaling" })).getByText("Off"));
	expect(nameCell().textContent).toMatch(/^Bulbasaur Lv10(?!→)/);
});

test("final evolution: every Pokémon counts as its final form, the box marks it and keeps the real ones", () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("bulba", "Bulbasaur", "AAA"), entry("pika", "Pikachu", "AAA")]));
	render(<App />);
	// Also on the Box tab: the real Pokémon, with its final form and skill level under it.
	fireEvent.click(screen.getByLabelText(/Final evolution/));
	const bulba = rowOf(section("Your box"), "Bulbasaur");
	expect(bulba.textContent).toContain("→ Venusaur");
	expect(bulba.querySelectorAll("td")[3].textContent).toMatch(/^\d+→\d+$/);
	fireEvent.click(screen.getByLabelText(/Final evolution/));
	expect(rowOf(section("Your box"), "Bulbasaur").textContent).not.toContain("Venusaur");
	fireEvent.click(screen.getByText("Slot solver"));
	expect(document.body.textContent).not.toContain("Venusaur");
	fireEvent.click(screen.getByLabelText(/Final evolution/));
	expect(document.body.textContent).toContain("Bulbasaur→Venusaur Lv60");
	expect(document.body.textContent).toContain("Pikachu→Raichu Lv60");
	expect(JSON.parse(localStorage.getItem("pscalc.finalEvolution") ?? "false")).toBe(true);
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].pokemonName).toBe("Bulbasaur");
});

test("max Sub Skill Seeds: solvers use upgraded subskills, the box keeps the real ones", () => {
	const meow = (id: string, lv10: SubSkillType) => ({ ...entry(id, "Meowscarada", "AAA"), subSkills: { lv10 } });
	renderSolver([meow("m1", "Helping Speed S"), meow("m2", "Helping Bonus")]);
	const icons = () => [...document.querySelectorAll("section.card tbody .subskill-icon")].map((i) => i.getAttribute("aria-label"));
	expect(icons()).toContain("Helping Speed S");
	fireEvent.click(screen.getByLabelText(/Max Sub Skill Seeds/));
	expect(icons()).toContain("Helping Speed M");
	expect(icons()).not.toContain("Helping Speed S");
	const upgraded = document.querySelector('section.card tbody .subskill-icon[aria-label="Helping Speed M"]');
	expect(upgraded?.getAttribute("title")).toBe("Lv10 Helping Speed M (Sub Skill Seed: was Helping Speed S)");
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].subSkills.lv10).toBe("Helping Speed S");
});

test("recipes are listed by energy, highest first, and changing the dish type picks the top one", () => {
	renderSolver([]);
	// The recipe picker shows each dish's picture: open it to read its options.
	const options = () => {
		fireEvent.click(screen.getByLabelText("Recipe"));
		const names = within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.getAttribute("aria-label") ?? "");
		fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
		return names;
	};
	const energies = () => options().map((o) => Number(/· ([\d,]+) energy/.exec(o)?.[1].replace(/,/g, "")));
	expect(energies().length).toBeGreaterThan(10);
	expect(energies()).toEqual([...energies()].sort((a, b) => b - a));
	expect(document.querySelectorAll(".dish-card .icon-select-button img.dish-icon")).toHaveLength(1);
	fireEvent.change(screen.getByLabelText("Type"), { target: { value: "dessert" } });
	expect(screen.getByLabelText("Recipe").getAttribute("title")).toBe(options()[0]);
	expect(energies()).toEqual([...energies()].sort((a, b) => b - a));
	expect(options().some((o) => o.startsWith("Slowpoke Tail Roll Cake"))).toBe(true);
});

test("each dish type remembers its dish: switching back brings it back (synced like the other settings)", () => {
	renderSolver([]);
	const recipe = () => screen.getByLabelText("Recipe").getAttribute("title") ?? "";
	const choose = (name: string) => {
		fireEvent.click(screen.getByLabelText("Recipe"));
		const option = within(screen.getByRole("listbox"))
			.getAllByRole("option")
			.find((o) => o.getAttribute("aria-label")?.includes(name));
		if (!option) throw new Error(`no ${name}`);
		fireEvent.click(option);
	};
	const type = (value: string) => fireEvent.change(screen.getByLabelText("Type"), { target: { value } });
	type("salad");
	choose("Guacamole and Chips");
	type("curry");
	choose("Avocado Gratin");
	type("dessert");
	// Never chosen: the top one.
	const topDessert = recipe();
	type("salad");
	expect(recipe()).toContain("Guacamole and Chips");
	type("curry");
	expect(recipe()).toContain("Avocado Gratin");
	type("dessert");
	expect(recipe()).toBe(topDessert);
	expect(JSON.parse(localStorage.getItem("pscalc.recipeByType") ?? "{}")).toMatchObject({
		salad: "bulldoze_guacamole_and_chips",
		curry: "overgrow_avocado_gratin",
	});
});

test("a dish chosen before dishes were remembered by type is kept when switching away and back", () => {
	localStorage.setItem("pscalc.recipeType", JSON.stringify("curry"));
	localStorage.setItem("pscalc.recipe", JSON.stringify("overgrow_avocado_gratin"));
	renderSolver([]);
	fireEvent.change(screen.getByLabelText("Type"), { target: { value: "salad" } });
	fireEvent.change(screen.getByLabelText("Type"), { target: { value: "curry" } });
	expect(screen.getByLabelText("Recipe").getAttribute("title")).toContain("Avocado Gratin");
});

test("the theme button cycles Auto → Light → Dark, saved per device (not synced)", () => {
	render(<App />);
	const button = () => screen.getByRole("button", { name: /^Theme: / });
	expect(button().getAttribute("aria-label")).toBe("Theme: Auto (follows your device) (click to change)");
	expect(document.documentElement.dataset.theme).toBeUndefined();
	fireEvent.click(button());
	expect(document.documentElement.dataset.theme).toBe("light");
	expect(localStorage.getItem("pscalc-theme")).toBe('"light"');
	fireEvent.click(button());
	expect(document.documentElement.dataset.theme).toBe("dark");
	expect(button().getAttribute("aria-label")).toBe("Theme: Dark (click to change)");
	fireEvent.click(button());
	expect(document.documentElement.dataset.theme).toBeUndefined();
	expect(Object.keys(localStorage).filter((k) => k.startsWith("pscalc.") && k.includes("theme"))).toEqual([]);
});

test("a branching Pokémon evolves into the default form, or the one chosen in the pop-up, everywhere", async () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([{ ...entry("ralts", "Ralts", "AAA", 3), nature: "Calm" }]));
	render(<App />);
	const box = section("Your box");
	// The card shows what it's counted as; Rarity and Rank judge it as a Gardevoir.
	expect(within(box).getByRole("button", { name: "→ Gardevoir" })).toBeTruthy();
	await waitFor(() => expect(rowOf(box, "Ralts").querySelector(".rank")?.getAttribute("title")).toMatch(/random rolls of Gardevoir/));

	// Choosing Gallade in the pop-up.
	fireEvent.click(within(box).getByRole("button", { name: "→ Gardevoir" }));
	const select = screen.getByLabelText(/Evolves into/) as HTMLSelectElement;
	expect([...select.options].map((o) => o.textContent)).toEqual(expect.arrayContaining(["Gardevoir (default)", "Gallade"]));
	fireEvent.change(select, { target: { value: "Gallade" } });
	fireEvent.click(screen.getByText("Save changes"));
	expect(JSON.parse(localStorage.getItem("pscalc.box.v1") ?? "[]")[0].evolveTo).toBe("Gallade");
	expect(within(box).getByRole("button", { name: "→ Gallade" })).toBeTruthy();
});

test("the productivity column shows each Pokémon's specialty per day before its ingredients", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			entry("sceptile", "Sceptile", "AAA", 4),
			entry("gardevoir", "Gardevoir", "AAA", 3),
			entry("chansey", "Chansey", "AAA", 3),
			entry("sandslash", "Sandslash", "AAA", 4),
			entry("heracross", "Heracross", "AAA", 4),
		]),
	);
	render(<App />);
	const box = section("Your box");
	expect(within(box).getByText("Productivity / day")).toBeTruthy();
	// The text as wider screens show it (phones show the .prod-compact forms instead).
	const cell = (label: string) => {
		const td = (rowOf(box, label).querySelector("td:nth-last-child(2)") as HTMLElement).cloneNode(true) as HTMLElement;
		for (const el of td.querySelectorAll(".prod-compact")) el.remove();
		return td.textContent ?? "";
	};
	// Strength Pokémon: strength and skill triggers; support: triggers and what they give; hybrid: triggers.
	expect(cell("Sceptile")).toMatch(/^Strength [\d,]+Skill ×[\d.]+/);
	expect(cell("Gardevoir")).toMatch(/^Skill ×[\d.]+ \(\+[\d,]+ energy\)/);
	expect(cell("Chansey")).toMatch(/^Skill ×[\d.]+/);
	// Heracross: its Extra Tasty chance, not its skill's ingredient count (100 or more a day).
	const tasty = Number(cell("Heracross").match(/^Skill ×[\d.]+ \(\+(\d+)% Extra Tasty\)/)?.[1]);
	expect(tasty).toBeGreaterThan(0);
	expect(tasty).toBeLessThan(50);
	// Ingredient Pokémon: just their ingredients (the skill's included).
	expect(cell("Sandslash")).not.toMatch(/Strength|Skill ×/);
	// Phones get a compact strength ("25.9K"), with the full numbers in the tooltip.
	expect(rowOf(box, "Sceptile").querySelector(".prod .prod-compact")?.textContent).toMatch(/^[\d.]+K$/);
	expect(rowOf(box, "Sceptile").querySelector(".prod")?.getAttribute("title")).toMatch(/^Strength [\d,]+ per day/);
	// Everyone still shows ingredients.
	for (const name of ["Sceptile", "Gardevoir", "Chansey", "Sandslash"]) expect(rowOf(box, name).querySelector("td:nth-last-child(2) .ing-icon")).toBeTruthy();
});

test("the Box can be filtered by what each Pokémon is kept for, as its final form", () => {
	localStorage.setItem(
		"pscalc.box.v1",
		JSON.stringify([
			entry("sceptile", "Sceptile", "AAA", 4),
			entry("ralts", "Ralts", "AAA", 2),
			entry("eevee", "Eevee", "AAA", 1),
			entry("chansey", "Chansey", "AAA", 3),
			entry("sandslash", "Sandslash", "AAA", 4),
		]),
	);
	render(<App />);
	const box = section("Your box");
	const filter = within(box).getByRole("group", { name: "Kept for" });
	const shown = () => [...box.querySelectorAll("tbody tr")].map((r) => r.querySelector("td:nth-child(2)")?.textContent?.split(/[→\s]/)[0]);
	fireEvent.click(within(filter).getByRole("button", { name: "Skill" }));
	// Ralts counts as Gardevoir (support), Chansey is ingredients + skill.
	expect(shown().sort()).toEqual(["Chansey", "Ralts"]);
	fireEvent.click(within(filter).getByRole("button", { name: "Skill" }));
	fireEvent.click(within(filter).getByRole("button", { name: "Strength" }));
	// Eevee counts as Espeon by default.
	expect(shown().sort()).toEqual(["Eevee", "Sceptile"]);
	fireEvent.click(within(filter).getByRole("button", { name: "Ingredients" }));
	expect(shown().sort()).toEqual(["Chansey", "Eevee", "Sandslash", "Sceptile"]);
});

test("the event bonus setting: this week's event by default, none, or a custom one edited in a pop-up", () => {
	vi.setSystemTime(new Date("2026-11-24T12:00:00"));
	try {
		render(<App />);
		const group = screen.getByRole("group", { name: "Event bonus" });
		expect(within(group).getByRole("button", { name: "Default" }).getAttribute("aria-pressed")).toBe("true");
		expect(group.textContent).toMatch(/skill rate ×1\.25 · dream shard skills ×1\.5 · until/);
		fireEvent.click(within(group).getByRole("button", { name: "Base" }));
		expect(group.textContent).toContain("No event bonus");
		expect(JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}").eventBonus).toBe("base");

		// Custom starts from this week's event, edited in a pop-up and saved as it changes.
		fireEvent.click(within(group).getByRole("button", { name: "Custom" }));
		const dialog = screen.getByRole("dialog", { name: "Custom event bonus" });
		expect((within(dialog).getByLabelText("skill rate") as HTMLSelectElement).value).toBe("1.25");
		fireEvent.change(within(dialog).getByLabelText("dish strength"), { target: { value: "1.5" } });
		fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
		expect(screen.queryByRole("dialog", { name: "Custom event bonus" })).toBeNull();
		const saved = JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}");
		expect(saved.eventBonus).toBe("custom");
		expect(saved.customEvent.effects).toMatchObject({ skillTrigger: 1.25, dreamShard: 1.5, dish: 1.5 });
		expect(group.textContent).toMatch(/dish strength ×1\.5/);
	} finally {
		vi.setSystemTime(new Date("2026-11-05T12:00:00"));
	}
});

test("next week's event: noted under Default, and copied into Custom with Start from to prepare for it", () => {
	vi.setSystemTime(new Date("2026-11-24T12:00:00"));
	try {
		render(<App />);
		const group = screen.getByRole("group", { name: "Event bonus" });
		expect(group.textContent).toMatch(/next: Super Skill Week Part 4 from Dec 7/);
		fireEvent.click(within(group).getByRole("button", { name: "Custom" }));
		const dialog = screen.getByRole("dialog", { name: "Custom event bonus" });
		const startFrom = within(dialog).getByLabelText("Start from") as HTMLSelectElement;
		const listed = [...startFrom.options].map((o) => o.textContent);
		expect(listed[1]).toBe("No effects");
		expect(listed[2]).toMatch(/^Dream Shard Week 3 \(Nov 23\s–\s30\) · now$/);
		expect(listed[3]).toMatch(/^Super Skill Week Part 4 \(Dec 7\s–\s14\)$/);
		// Past events too, the latest first, with the year: e.g. last year's New Year.
		const past = [...startFrom.querySelectorAll('optgroup[label="Past events"] option')].map((o) => o.textContent ?? "");
		expect(past[0]).toMatch(/^Bountiful Banquet Week Vol1 \(Nov 16\s–\s23, 2026\)$/);
		expect(past).toContainEqual(expect.stringMatching(/^New Year 2026 1st Week \(Dec 29, 2025\s–\sJan 4, 2026\)$/));
		fireEvent.change(startFrom, { target: { value: "new year 2026 1st week" } });
		expect((within(dialog).getByLabelText("skill rate") as HTMLSelectElement).value).toBe("1.25");
		expect((within(dialog).getByLabelText("skill level") as HTMLSelectElement).value).toBe("1");
		fireEvent.change(startFrom, { target: { value: "super skill week part 4" } });
		expect((within(dialog).getByLabelText("skill rate") as HTMLSelectElement).value).toBe("1.5");
		expect((within(dialog).getByLabelText("skill level") as HTMLSelectElement).value).toBe("3");
		expect((within(dialog).getByLabelText("Applies to") as HTMLSelectElement).value).toBe("Skills");
		const saved = JSON.parse(localStorage.getItem("pscalc.yieldOptions") ?? "{}");
		expect(saved.customEvent).toEqual({ target: { specialty: "Skills" }, effects: { skillTrigger: 1.5, skillLevel: 3 }, basedOn: "super skill week part 4" });
		expect(group.textContent).toMatch(/based on Super Skill Week Part 4 \(Dec 7\s–\s14\) · skill rate ×1\.5 · skill level \+3/);
		// "No effects" clears it.
		fireEvent.change(startFrom, { target: { value: "(none)" } });
		expect(group.textContent).toContain("no effects");
		expect(group.textContent).not.toContain("based on");
	} finally {
		vi.setSystemTime(new Date("2026-11-05T12:00:00"));
	}
});

test("Start from says when no further event is announced yet", () => {
	// After every announced event has ended (the list grows as events are announced: the daily update fetches it).
	const lastEnd = Math.max(...upcomingEvents(new Date(0)).map((e) => e.end.getTime()));
	vi.setSystemTime(new Date(lastEnd + 86400_000));
	try {
		render(<App />);
		const group = screen.getByRole("group", { name: "Event bonus" });
		expect(group.textContent).not.toContain("next:");
		fireEvent.click(within(group).getByRole("button", { name: "Custom" }));
		const startFrom = within(screen.getByRole("dialog")).getByLabelText("Start from") as HTMLSelectElement;
		const upcoming = [...startFrom.querySelectorAll('optgroup[label="Now and upcoming"] option')] as HTMLOptionElement[];
		expect(upcoming.map((o) => [o.textContent, o.disabled])).toEqual([["No upcoming event announced yet", true]]);
		expect(startFrom.options[1].textContent).toBe("No effects");
		// Every event is in the past by now.
		expect(startFrom.querySelectorAll('optgroup[label="Past events"] option').length).toBe(upcomingEvents(new Date(0)).length);
	} finally {
		vi.setSystemTime(new Date("2026-11-05T12:00:00"));
	}
});

test("rarity and rank results are kept in the browser under this rating version (not synced)", async () => {
	localStorage.setItem("pscalc.box.v1", JSON.stringify([entry("sceptile", "Sceptile", "AAA", 4)]));
	render(<App />);
	const box = section("Your box");
	await waitFor(() => expect(within(box).queryByText("Rarity…")).toBeNull());
	await waitFor(() => expect(rowOf(box, "Sceptile").querySelector(".rank")?.textContent).toMatch(/^[SABCD] Top/), { timeout: 10000 });
	await waitFor(() => expect(localStorage.getItem("pscalc-ratings")).toBeTruthy(), { timeout: 3000 });
	await waitFor(() => expect(localStorage.getItem("pscalc-ranks")).toBeTruthy(), { timeout: 3000 });
	for (const storageKey of ["pscalc-ratings", "pscalc-ranks"]) {
		const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
		expect(saved.version).toBe(__RATING_VERSION__);
		expect(saved.entries.some(([key, result]: [string, { grade: string } | null]) => key.includes("Sceptile") && result?.grade)).toBe(true);
	}
});
