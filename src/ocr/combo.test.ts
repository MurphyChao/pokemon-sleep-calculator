import { comboFromIcons, mythIngredientsFromIcons } from "./combo";

test("comboFromIcons maps the recognized Lv30 / Lv60 ingredients to the Pokémon's slots", () => {
	// Charizard: Bean Sausage / Warming Ginger / Fiery Herb.
	expect(comboFromIcons("Charizard", { lv30: "sausage", lv60: "herb" })).toBe("AAC");
	expect(comboFromIcons("Charizard", { lv30: "ginger", lv60: "ginger" })).toBe("ABB");
	// Lv30 can't be the third ingredient; unknown icons or Pokémon give nothing.
	expect(comboFromIcons("Charizard", { lv30: "herb", lv60: "herb" })).toBeUndefined();
	expect(comboFromIcons("Charizard", { lv30: "sausage" })).toBeUndefined();
	expect(comboFromIcons("Charizard", undefined)).toBeUndefined();
	expect(comboFromIcons("Nope", { lv30: "sausage", lv60: "herb" })).toBeUndefined();
});

test("mythIngredientsFromIcons fills Mew's slots it has reached from icons it can have there", () => {
	expect(mythIngredientsFromIcons("Mew", 60, { lv1: "soy", lv30: "oil", lv60: "tail" })).toEqual(["soy", "oil", "tail"]);
	// Lv60 not reached yet (its icon is a "—"), Lv1 behind the name card: the usual ones.
	expect(mythIngredientsFromIcons("Mew", 35, { lv30: "soy", lv60: "oil" })).toEqual(["egg", "soy", null]);
	// Mew's Lv30 slot is shown (faded) before Lv30 too; Darkrai's isn't decided yet.
	expect(mythIngredientsFromIcons("Mew", 25, { lv30: "soy", lv60: "oil" })).toEqual(["egg", "soy", null]);
	expect(mythIngredientsFromIcons("Darkrai", 25, { lv1: "milk", lv30: "soy" })).toEqual(["milk", null, null]);
	// Slowpoke Tail can't be at Lv1; Pumpkin isn't one of Mew's.
	expect(mythIngredientsFromIcons("Mew", 60, { lv1: "tail", lv30: "pumpkin" })).toEqual(["egg", "herb", "leek"]);
	expect(mythIngredientsFromIcons("Charizard", 60, { lv1: "soy" })).toBeUndefined();
});
