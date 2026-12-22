import { type BoxEntry } from "./box";
import { bestEnergyTeam, dishStrength, type EnergyMember, minTeamShare, type EnergyProblem, resolveMembers, resolveTeam, settledHeals, swapAnalysis, teamEnergy, weightedEnergy, weightedHealSources, withExtraHelps } from "./energy";
import { type Recipe, recipes } from "./recipes";
import { dailyIngredientYieldDetail, helpingBonusRate } from "./yield";

const salad = recipes.find((r) => r.id === "scald_chunky_salad") as Recipe;

test("dish strength: base ingredient strength × recipe bonus × recipe level × field bonus", () => {
	// 20 pumpkin, 30 potato, 18 corn, 27 mushroom; bonus 61%.
	const base = 20 * 250 + 30 * 124 + 18 * 140 + 27 * 167;
	expect(dishStrength(salad, 1, 0)).toBeCloseTo(base * 1.61);
	// Recipe level 30: +61%. Field bonus 50%.
	expect(dishStrength(salad, 30, 50)).toBeCloseTo(base * 1.61 * 1.61 * 1.5);
});

test("coverage is the scarcest ingredient's share, capped at 1", () => {
	const problem = { recipe: salad, dishStrength: 1000 };
	const half: EnergyMember = {
		id: "a",
		yield: { pumpkin: 30, potato: 45, corn: 27, mushroom: 40.5 },
		berry: 100,
		skill: 50,
	};
	const e = teamEnergy([half], problem);
	expect(e.coverage).toBeCloseTo(0.5);
	expect(e.total).toBeCloseTo(150 + 3 * 0.5 * 1000 * e.tastyMultiplier);
	const twice = teamEnergy([half, { ...half, id: "b" }, { ...half, id: "c" }], problem);
	expect(twice.coverage).toBe(1);
});

/** Deterministic pseudo-random numbers. */
function rng(seed: number) {
	let s = seed;
	return () => {
		s = (s * 1103515245 + 12345) % 2147483648;
		return s / 2147483648;
	};
}

function bruteForce(members: EnergyMember[], problem: EnergyProblem, pinned: string[]) {
	let best = Number.NEGATIVE_INFINITY;
	const n = members.length;
	for (let mask = 0; mask < 1 << n; mask++) {
		const team = members.filter((_, i) => mask & (1 << i));
		if (team.length !== Math.min(5, n)) continue;
		if (!pinned.every((id) => team.some((m) => m.id === id))) continue;
		best = Math.max(best, teamEnergy(team, problem).total);
	}
	return best;
}

test("fractional search beats or matches every 5-member team, within 5 slots, and no random sharing beats it", () => {
	const r = rng(7);
	const problem = { recipe: salad, dishStrength: dishStrength(salad, 20, 0) };
	const ings = ["pumpkin", "potato", "corn", "mushroom", "apple"] as const;
	for (let trial = 0; trial < 30; trial++) {
		const n = 6 + Math.floor(r() * 7);
		const withTasty = trial % 2 === 0;
		const members: EnergyMember[] = Array.from({ length: n }, (_, i) => {
			const y: EnergyMember["yield"] = {};
			for (const ing of ings) if (r() < 0.4) y[ing] = Math.round(r() * 60);
			return {
				id: `m${i}`,
				yield: y,
				berry: Math.round(r() * 8000),
				skill: r() < 0.3 ? Math.round(r() * 5000) : 0,
				...(withTasty && r() < 0.2 && { tasty: { perTrigger: 4 + Math.round(r() * 6), triggersPerDay: r() * 6 } }),
			};
		});
		const pinned = trial % 3 === 0 ? ["m1"] : [];
		const got = bestEnergyTeam(members, problem, pinned);
		expect(got.energy.total).toBeGreaterThanOrEqual(bruteForce(members, problem, pinned) - 1e-6);
		expect(got.slots).toBeLessThanOrEqual(5 + 1e-9);
		for (const share of got.usage.values()) {
			expect(share).toBeGreaterThanOrEqual(minTeamShare - 1e-9);
			expect(share).toBeLessThanOrEqual(1 + 1e-9);
		}
		for (const id of pinned) expect(got.usage.get(id)).toBe(1);
		expect(got.energy.total).toBeCloseTo(weightedEnergy(got.entries, problem).total, 6);
		if (!withTasty && pinned.length === 0) {
			// The search is optimal: random ways of sharing 5 slots (each share 0 or at least a fifth of the time)
			// never do better.
			for (let k = 0; k < 200; k++) {
				const raw = members.map(() => (r() < 0.5 ? 0 : r()));
				const total = raw.reduce((x, y) => x + y, 0) || 1;
				const shares = raw
					.map((x) => Math.min(1, (x * 5) / Math.max(5, total)))
					.map((x) => (x < minTeamShare ? 0 : x));
				const e = weightedEnergy(
					members.map((member, i) => ({ member, share: shares[i] })),
					problem,
				);
				expect(e.total).toBeLessThanOrEqual(got.energy.total + 1e-6);
			}
		}
	}
});

test("uses half slots when two gatherers are each only half needed: 6 Pokémon in 5 slots", () => {
	const problem = { recipe: { ...salad, ingredients: { pumpkin: 10, potato: 10 } }, dishStrength: 100000 };
	const m = (id: string, berry: number, y: EnergyMember["yield"]): EnergyMember => ({ id, yield: y, berry, skill: 0 });
	const members = [
		m("pumpkin", 0, { pumpkin: 60 }),
		m("potato", 0, { potato: 60 }),
		...[0, 1, 2, 3, 4].map((i) => m(`berry${i}`, 1000, {})),
	];
	const best = bestEnergyTeam(members, problem);
	expect(best.usage.get("pumpkin")).toBeCloseTo(0.5);
	expect(best.usage.get("potato")).toBeCloseTo(0.5);
	expect(best.slots).toBeCloseTo(5);
	expect(best.ids).toHaveLength(6);
	expect(best.energy.coverage).toBeCloseTo(1);
	expect(best.energy.berry).toBeCloseTo(4000);
});

test("a share is 0 or at least a fifth of the time: a gatherer needed 5% of the time gets 0.2", () => {
	const problem = { recipe: { ...salad, ingredients: { pumpkin: 10 } }, dishStrength: 100000 };
	const m = (id: string, berry: number, y: EnergyMember["yield"]): EnergyMember => ({ id, yield: y, berry, skill: 0 });
	// 30 pumpkins a day are needed: 5% of this gatherer's 600.
	const members = [m("pumpkin", 0, { pumpkin: 600 }), ...[0, 1, 2, 3, 4].map((i) => m(`berry${i}`, 1000, {}))];
	const best = bestEnergyTeam(members, problem);
	expect(best.usage.get("pumpkin")).toBeCloseTo(minTeamShare);
	expect(best.energy.coverage).toBeCloseTo(1);
	expect(best.energy.berry).toBeCloseTo(1000 * (5 - minTeamShare));
	expect(best.slots).toBeCloseTo(5);
	// Not worth a fifth of the time: left out rather than given a sliver.
	const cheap = bestEnergyTeam(members, { ...problem, dishStrength: 10 });
	expect(cheap.ids).not.toContain("pumpkin");
});

describe("extra helps (Extra Helpful S, Skillful Help S)", () => {
	const giver = (id: string, bonusRolls: number): EnergyMember => ({
		id,
		yield: {},
		berry: 100,
		skill: 0,
		extraHelps: { helpsPerDay: 50, triggersPerDay: 10, bonusRolls },
	});
	const berries = (id: string): EnergyMember => ({
		id,
		yield: { pumpkin: 10 },
		berry: 1000,
		skill: 2000,
		perHelp: { berry: 20, yield: { pumpkin: 0.5 } },
		perTrigger: { skill: 400, yield: {} },
		skillRate: 0.1,
	});

	test("each member gets a fifth of the extra helps, each bringing its own help's output; Skillful Help S can trigger its skill", () => {
		const helped = withExtraHelps(berries("a"), [giver("g", 0).extraHelps!]);
		// 50 helps a day, a fifth to each of the 5 members: 10 helps × (20 berry strength, 0.5 pumpkin).
		expect(helped.berry).toBeCloseTo(1000 + 10 * 20);
		expect(helped.yield.pumpkin).toBeCloseTo(10 + 10 * 0.5);
		expect(helped.skill).toBe(2000);
		// Skillful Help S: 10 triggers a day, picked 2 of them, each a 1 − 0.9² chance of one more skill trigger.
		const lucky = withExtraHelps(berries("a"), [giver("g", 2).extraHelps!]);
		expect(lucky.skill).toBeCloseTo(2000 + 2 * (1 - 0.9 ** 2) * 400);
		// Half the time on the team: half of it.
		const half = withExtraHelps(berries("a"), [{ helpsPerDay: 25, triggersPerDay: 5, bonusRolls: 0 }]);
		expect(half.berry).toBeCloseTo(1000 + 5 * 20);
	});

	test("the solver counts the extra helps in the teammates that get them", () => {
		const problem = { recipe: { ...salad, ingredients: { pumpkin: 1 } }, dishStrength: 0 };
		const generous: EnergyMember = { ...giver("g", 0), extraHelps: { helpsPerDay: 500, triggersPerDay: 10, bonusRolls: 0 } };
		const members = [generous, ...[0, 1, 2, 3, 4].map((i) => berries(`b${i}`))];
		const best = bestEnergyTeam(members, problem);
		// The giver's own 100 berries are worth far less than a berry member's 3,000, but its 500 extra helps a day
		// give each of the 4 others 100 helps (2,000 strength): 4 × 5,000 + 100 beats 5 × 3,000.
		expect(best.ids).toContain("g");
		const others = best.entries.filter((e) => e.member.id !== "g");
		expect(others).toHaveLength(4);
		expect(others.every((e) => Math.abs(e.member.berry - 3000) < 1e-6)).toBe(true);
		expect(best.energy.total).toBeCloseTo(4 * 5000 + 100);
		// Without it, the same as five berry members.
		expect(bestEnergyTeam(members, problem, [], ["g"]).energy.total).toBeCloseTo(5 * 3000);
	});
});

test("excluded members are never picked; small boxes use everyone", () => {
	const problem = { recipe: salad, dishStrength: 5000 };
	const m = (id: string, berry: number): EnergyMember => ({ id, yield: {}, berry, skill: 0 });
	const members = [m("a", 1), m("b", 2), m("c", 3)];
	expect(bestEnergyTeam(members, problem).ids.sort()).toEqual(["a", "b", "c"]);
	expect(bestEnergyTeam(members, problem, [], ["b"]).ids.sort()).toEqual(["a", "c"]);
});

test("favorite berries double berry strength; ingredient skills add no skill strength", () => {
	const e: BoxEntry = { id: "x", pokemonName: "Sandslash", level: 60, ingredient: "ABC", nature: "Serious", subSkills: {} };
	const none = dailyIngredientYieldDetail(e);
	const fav = dailyIngredientYieldDetail(e, undefined, { favorites: ["ground", "fire", "rock"], fieldBonus: 0 });
	const other = dailyIngredientYieldDetail(e, undefined, { favorites: ["water", "fire", "rock"], fieldBonus: 0 });
	expect(none.berryStrength).toBeGreaterThan(0);
	expect(fav.berryStrength).toBeCloseTo(2 * none.berryStrength, 0);
	expect(other.berryStrength).toBeCloseTo(none.berryStrength);
	// Sandslash's Ingredient Draw goes into the dish, not the skill column.
	expect(none.skillStrength).toBe(0);

	const raichu = dailyIngredientYieldDetail({ ...e, pokemonName: "Raichu", ingredient: "AAA" });
	expect(raichu.skillStrength).toBeGreaterThan(0); // Charge Strength S
});

describe("swapAnalysis", () => {
	const problem = { recipe: salad, dishStrength: dishStrength(salad, 50, 0) };
	const supply = (f: number) => ({ pumpkin: 60 * f, potato: 90 * f, corn: 54 * f, mushroom: 81 * f });
	const otherMembers: EnergyMember[] = [0, 1, 2, 3].map((i) => ({ id: `o${i}`, yield: supply(0.14), berry: 5000, skill: 0 }));
	const others = otherMembers.map((member) => ({ member, share: 1 }));
	const dedenne: EnergyMember = { id: "d", yield: {}, berry: 6852, skill: 0, tasty: { perTrigger: 10, triggersPerDay: 3.23 } };
	const sceptile: EnergyMember = { id: "s", yield: {}, berry: 9580, skill: 17728 };

	test("'never' and 'always' match the fixed teams", () => {
		const a = swapAnalysis(others, dedenne, sceptile, problem);
		if (!a) throw new Error("no analysis");
		const never = a.options[0];
		const always = a.options[a.options.length - 1];
		expect(never.policy.share).toBe(0);
		expect(always.policy.share).toBeCloseTo(1);
		expect(never.energy.total).toBeCloseTo(teamEnergy([...otherMembers, sceptile], problem).total, 3);
		expect(always.energy.total).toBeCloseTo(teamEnergy([...otherMembers, dedenne], problem).total, 3);
	});

	test("swapping by bonus beats both fixed choices when they are close", () => {
		const a = swapAnalysis(others, dedenne, sceptile, problem);
		if (!a) throw new Error("no analysis");
		const fixedBest = Math.max(a.options[0].energy.total, a.options[a.options.length - 1].energy.total);
		expect(a.best.energy.total).toBeGreaterThan(fixedBest);
		expect(a.best.policy.share).toBeGreaterThan(0);
		expect(a.best.policy.share).toBeLessThan(1);
	});

	test("no analysis without an Extra Tasty Pokémon", () => {
		expect(swapAnalysis(others, sceptile, dedenne, problem)).toBeUndefined();
	});
});

describe("healers (simulated energy)", () => {
	const problem = { recipe: salad, dishStrength: dishStrength(salad, 30, 0) };
	/** Synthetic member whose output grows with the healing it receives. */
	const member = (id: string, berry: number, y: EnergyMember["yield"], heal?: EnergyMember["heal"]): EnergyMember => {
		const base: EnergyMember = { id, yield: y, berry, skill: 0, ...(heal && { heal }) };
		const at = (h: { count: number; energy: number } | undefined): EnergyMember => {
			const f = 1 + (h ? (h.count * h.energy) / 200 : 0);
			const scaled = Object.fromEntries(Object.entries(y).map(([k, v]) => [k, (v ?? 0) * f]));
			return { ...base, berry: berry * f, yield: scaled, at };
		};
		return { ...base, at };
	};

	test("healers' triggers are counted with the team's healing, settled (two healers heal each other)", () => {
		/** A healer that helps, and so triggers, faster the more healing it gets. */
		const healer = (id: string, triggers: number): EnergyMember => {
			const at = (h: { count: number; energy: number } | undefined): EnergyMember => {
				const f = 1 + (h ? (h.count * h.energy) / 400 : 0);
				return { id, yield: {}, berry: 1000 * f, skill: 0, heal: { team: 18, self: 0, triggersPerDay: triggers * f }, at };
			};
			return { ...at(undefined), at };
		};
		const a = healer("a", 3);
		const b = healer("b", 2);
		const heals = settledHeals([
			{ member: a, share: 1 },
			{ member: b, share: 0.5 },
		]);
		expect(heals[0].triggersPerDay).toBeGreaterThan(3);
		expect(heals[1].triggersPerDay).toBeGreaterThan(1);
		// Settled: healed by these heals, each triggers as counted (b for half the time).
		const again = resolveMembers([a, b], heals).map((m) => m.heal!.triggersPerDay);
		expect(again[0]).toBeCloseTo(heals[0].triggersPerDay, 2);
		expect(again[1] * 0.5).toBeCloseTo(heals[1].triggersPerDay, 2);
		// Without healers, nothing to settle.
		expect(settledHeals([{ member: member("x", 1, {}), share: 1 }])).toEqual([]);
	});

	test("a weak healer makes the team when its healing is worth more than a stronger member", () => {
		const others = [0, 1, 2, 3].map((i) => member(`o${i}`, 6000, { pumpkin: 10, potato: 15, corn: 9, mushroom: 14 }));
		const healer = member("healer", 1000, {}, { team: 18, self: 0, triggersPerDay: 3 });
		const strong = member("strong", 4000, {});
		const best = bestEnergyTeam([...others, healer, strong], problem);
		expect(best.ids).toContain("healer");
		// The reported team is the healed one.
		expect(best.entries.find((e) => e.member.id === "o0")?.member.berry).toBeGreaterThan(6000);
	});

	test("beats or matches every 5-member team", () => {
		const r = rng(11);
		for (let trial = 0; trial < 15; trial++) {
			const members = Array.from({ length: 8 }, (_, i) =>
				member(
					`m${i}`,
					Math.round(r() * 8000),
					r() < 0.6 ? { pumpkin: r() * 30, potato: r() * 40, corn: r() * 25, mushroom: r() * 35 } : {},
					r() < 0.35 ? { team: r() < 0.5 ? 18 : 3, self: 0, triggersPerDay: 1 + r() * 3 } : undefined,
				),
			);
			let brute = Number.NEGATIVE_INFINITY;
			for (let mask = 0; mask < 1 << 8; mask++) {
				const team = members.filter((_, i) => mask & (1 << i));
				if (team.length !== 5) continue;
				brute = Math.max(brute, teamEnergy(resolveTeam(team), problem).total);
			}
			expect(bestEnergyTeam(members, problem).energy.total).toBeGreaterThanOrEqual(brute - 1e-6);
		}
	});
});

test("the best team is never beaten by 'best 4-slot team without A and B, plus B full time' (many special members)", () => {
	const problem = { recipe: salad, dishStrength: dishStrength(salad, 60, 0) };
	const r = rng(23);
	for (let trial = 0; trial < 12; trial++) {
		const members: EnergyMember[] = Array.from({ length: 12 }, (_, i) => {
			const y: EnergyMember["yield"] = {};
			for (const ing of ["pumpkin", "potato", "corn", "mushroom"] as const) if (r() < 0.35) y[ing] = r() * 90;
			const base: EnergyMember = {
				id: `m${i}`,
				yield: y,
				berry: r() * 9000,
				skill: r() < 0.3 ? r() * 20000 : 0,
				// Five Extra Tasty Pokémon or healers: leaving one out changes how finely the rest are searched.
				...(i < 3 && { tasty: { perTrigger: 6 + Math.round(r() * 4), triggersPerDay: 2 + r() * 3 } }),
				...(i >= 3 && i < 5 && { heal: { team: 12 + r() * 6, self: 0, triggersPerDay: 1 + r() * 4 } }),
			};
			const at = (h: { count: number; energy: number } | undefined): EnergyMember => {
				const f = 1 + (h ? (h.count * h.energy) / 300 : 0);
				return {
					...base,
					berry: base.berry * f,
					skill: base.skill * f,
					yield: Object.fromEntries(Object.entries(y).map(([k, v]) => [k, (v ?? 0) * f])),
					at,
				};
			};
			return { ...base, at };
		});
		const best = bestEnergyTeam(members, problem);
		const raw = (id: string) => members.find((m) => m.id === id) as EnergyMember;
		for (let ai = 0; ai < 5; ai++) {
			for (const bi of [6, 9]) {
				const rest = bestEnergyTeam(members, problem, [], [members[ai].id, members[bi].id], 4);
				const team = [
					...rest.entries.map((x) => ({ member: raw(x.member.id), share: x.share })),
					{ member: members[bi], share: 1 },
				];
				const heals = weightedHealSources(team);
				const resolved = team.map((x) => ({ member: resolveMembers([x.member], heals)[0], share: x.share }));
				expect(weightedEnergy(resolved, problem).total).toBeLessThanOrEqual(best.energy.total + 1e-6);
			}
		}
	}
});

describe("Helping Bonus", () => {
	const problem = { recipe: salad, dishStrength: 0 };
	/** A berry Pokémon whose strength rises 5.3% per teammate's Helping Bonus. */
	const berries = (id: string, berry: number, helpingBonus = false): EnergyMember => {
		const at = (helpers: number): EnergyMember => ({
			id,
			yield: {},
			berry: berry * (1 + helpingBonusRate * helpers),
			skill: 0,
			...(helpingBonus && { helpingBonus: true }),
			withHelpers: at,
		});
		return at(0);
	};
	const box = [
		berries("a1", 1000),
		berries("a2", 1000),
		berries("a3", 1000),
		berries("a4", 1000),
		berries("a5", 1000),
		berries("hb", 900, true),
		berries("a6", 950),
	];

	it("puts a Helping Bonus Pokémon on the team when the others' faster helping is worth it", () => {
		const best = bestEnergyTeam(box, problem);
		// Without Helping Bonus the five 1000s win (5000); with "hb" on board: 900 + 4 × 1000 × 1.0526 ≈ 5110.
		expect(best.ids).toContain("hb");
		expect(best.helpers).toBe(1);
		expect(best.energy.total).toBeCloseTo(900 + 4000 * (1 + helpingBonusRate), 6);
		// Counted as the members actually perform: the total matches their shares and outputs.
		expect(weightedEnergy(best.entries, problem).total).toBeCloseTo(best.energy.total, 6);
	});

	it("leaves it out when it's too weak to pay for its slot", () => {
		const weak = box.map((m) => (m.id === "hb" ? berries("hb", 100, true) : m));
		const best = bestEnergyTeam(weak, problem);
		expect(best.ids).not.toContain("hb");
		expect(best.helpers).toBe(0);
		expect(best.energy.total).toBeCloseTo(5000, 6);
	});

	it("respects Exclude and Pin", () => {
		expect(bestEnergyTeam(box, problem, [], ["hb"]).ids).not.toContain("hb");
		const pinned = bestEnergyTeam(box.map((m) => (m.id === "hb" ? berries("hb", 100, true) : m)), problem, ["hb"]);
		expect(pinned.ids).toContain("hb");
		expect(pinned.helpers).toBe(1);
	});
});
