import { expect, test } from "vitest";
import { mintWorthIt } from "./rank";

test("a mint is suggested when it ends at Rank S and at least halves the top %", () => {
	// A → S, top 5.3% → 0.3%: worth it.
	expect(mintWorthIt({ better: 0.053 }, { better: 0.003, grade: "S" })).toBe(true);
	// S already, top 2.8% → 0.4%: still worth it.
	expect(mintWorthIt({ better: 0.028 }, { better: 0.004, grade: "S" })).toBe(true);
	// Exactly halved counts.
	expect(mintWorthIt({ better: 0.04 }, { better: 0.02, grade: "S" })).toBe(true);
	// A → S but only 3.0% → 2.4%: too small a gain for a scarce mint.
	expect(mintWorthIt({ better: 0.03 }, { better: 0.024, grade: "S" })).toBe(false);
	// Halved but not S (40% → 15%).
	expect(mintWorthIt({ better: 0.4 }, { better: 0.15, grade: "A" })).toBe(false);
	// Nothing beats it already: nothing to halve.
	expect(mintWorthIt({ better: 0 }, { better: 0, grade: "S" })).toBe(false);
});
