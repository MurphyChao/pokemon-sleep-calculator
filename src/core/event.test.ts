import { afterEach, expect, test, vi } from "vitest";
import type { BoxEntry } from "./box";
import {
	activeEvent,
	currentEvent,
	eventDishMultiplier,
	eventFromGame,
	eventKey,
	eventParameter,
	eventPotMultiplier,
	eventTitle,
	gameEvents,
	nextEvent,
	upcomingEvents,
} from "./event";
import { BonusEventData } from "../vendor/pokesleep-tool/data/events";
import { dailyIngredientYieldDetail, defaultYieldOptions } from "./yield";

const duringDreamShardWeek = new Date("2026-11-24T12:00:00");
afterEach(() => vi.setSystemTime(new Date("2026-11-05T12:00:00")));

test("the default follows the event running now; base has none; custom is the user's own", () => {
	expect(currentEvent(duringDreamShardWeek)?.name).toBe("dream shard week 3");
	expect(currentEvent(new Date("2026-11-05T12:00:00"))).toBeUndefined();
	expect(eventParameter({ eventBonus: "default" }, duringDreamShardWeek)).toEqual({ event: "dream shard week 3" });
	expect(eventParameter({ eventBonus: "base" }, duringDreamShardWeek)).toEqual({ event: "none" });
	expect(eventParameter({}, new Date("2026-11-05T12:00:00"))).toEqual({ event: "none" });
	const custom = eventParameter({ eventBonus: "custom", customEvent: { target: { specialty: "Skills" }, effects: { dish: 1.5 } } });
	expect(custom.event).toBe("custom");
	expect(custom.customEventBonus?.target).toEqual({ specialty: "Skills" });
	expect(custom.customEventBonus?.effects.dish).toBe(1.5);
	expect(custom.customEventBonus?.effects.skillTrigger).toBe(1);
	// This week: skill rate ×1.25 and dream shard skills ×1.5.
	const now = activeEvent({ eventBonus: "default" }, duringDreamShardWeek);
	expect(now?.effects.skillTrigger).toBe(1.25);
	expect(now?.effects.dreamShard).toBe(1.5);
	// Keys tell the cases apart (no event = base, so the shipped rank tables still apply).
	expect(eventKey({ eventBonus: "default" }, new Date("2026-11-05T12:00:00"))).toBe(eventKey({ eventBonus: "base" }));
	expect(eventKey({ eventBonus: "default" }, duringDreamShardWeek)).not.toBe(eventKey({ eventBonus: "base" }));
	expect(eventDishMultiplier({ eventBonus: "custom", customEvent: { target: {}, effects: { dish: 1.25 } } })).toBe(1.25);
	expect(eventPotMultiplier({ eventBonus: "base" })).toBe(1);
});

test("the yield model applies the event: more skill triggers, and more dream shards for dream shard skills", () => {
	vi.setSystemTime(duringDreamShardWeek);
	const swalot: BoxEntry = { id: "s", pokemonName: "Swalot", level: 50, skillLevel: 4, ingredient: "AAA", nature: "Serious", subSkills: {} };
	const base = dailyIngredientYieldDetail(swalot, { ...defaultYieldOptions, eventBonus: "base" });
	const week = dailyIngredientYieldDetail(swalot, { ...defaultYieldOptions, eventBonus: "default" });
	expect(week.skillsPerDay / base.skillsPerDay).toBeGreaterThan(1.15);
	// Shards per trigger ×1.5 on top of the extra triggers.
	expect(week.skillValue / week.skillsPerDay / (base.skillValue / base.skillsPerDay)).toBeCloseTo(1.5, 2);
});

test("upcoming events: the one running, then those announced; a game event copied as a custom one", () => {
	// The first two: the list keeps growing as events are announced (the daily update fetches it).
	expect(upcomingEvents(duringDreamShardWeek).slice(0, 2).map((e) => e.name)).toEqual(["dream shard week 3", "super skill week part 4"]);
	expect(nextEvent(duringDreamShardWeek)?.name).toBe("super skill week part 4");
	// Once the last one announced has started, nothing further is.
	const last = upcomingEvents(new Date(0)).at(-1);
	if (!last) throw new Error("no events");
	expect(nextEvent(new Date(last.start.getTime() + 3600_000))).toBeUndefined();
	expect(eventTitle("super skill week part 4")).toBe("Super Skill Week Part 4");
	const next = nextEvent(duringDreamShardWeek);
	if (!next) throw new Error("no next event");
	const copy = eventFromGame(next);
	expect(copy).toEqual({ target: { specialty: "Skills" }, effects: { skillTrigger: 1.5, skillLevel: 3 }, basedOn: "super skill week part 4" });
	// The copy applies as the event itself would.
	const custom = activeEvent({ eventBonus: "custom", customEvent: copy });
	expect(custom?.target).toEqual({ specialty: "Skills" });
	expect(custom?.effects).toEqual(activeEvent({ eventBonus: "default" }, new Date("2026-12-08T12:00:00"))?.effects);
});

test("our own events (announced, not in pokesleep-tool's list yet): New Year 2027, until pokesleep-tool has it", () => {
	const week1 = new Date("2026-12-30T12:00:00");
	const week2 = new Date("2027-01-06T12:00:00");
	if (gameEvents().filter((e) => e.name.startsWith("new year 2027")).length < 2) return; // pokesleep-tool has it now
	expect(currentEvent(week1)?.name).toBe("new year 2027 1st week");
	expect(currentEvent(week2)?.name).toBe("new year 2027 2nd week");
	expect(currentEvent(new Date("2027-01-12T12:00:00"))?.name ?? "").not.toMatch(/^new year 2027/);
	// pokesleep-tool's yield model doesn't know them by name: their effects go to it as a custom event's.
	const p = eventParameter({ eventBonus: "default" }, week1);
	expect(p.event).toBe("custom");
	expect(p.customEventBonus?.effects).toMatchObject({ skillTrigger: 1.25, skillLevel: 1, dish: 1 });
	expect(eventKey({ eventBonus: "default" }, week1)).toBe("new year 2027 1st week");
	expect(eventDishMultiplier({ eventBonus: "default" }, week1)).toBe(1);
	expect(eventDishMultiplier({ eventBonus: "default" }, week2)).toBe(1.25);
	expect(eventParameter({ eventBonus: "default" }, week2).customEventBonus?.effects.skillTrigger).toBe(1);
	expect(nextEvent(week1)?.name).toBe("new year 2027 2nd week");

	// The yield model applies week 1: more skill triggers.
	vi.setSystemTime(week1);
	const swalot: BoxEntry = { id: "s", pokemonName: "Swalot", level: 50, skillLevel: 4, ingredient: "AAA", nature: "Serious", subSkills: {} };
	const base = dailyIngredientYieldDetail(swalot, { ...defaultYieldOptions, eventBonus: "base" });
	const week = dailyIngredientYieldDetail(swalot, { ...defaultYieldOptions, eventBonus: "default" });
	expect(week.skillsPerDay / base.skillsPerDay).toBeGreaterThan(1.15);
});

test("our own events give way to pokesleep-tool's for the same days", () => {
	const ev = (name: string, start: string, end: string) => new BonusEventData({ name, start, end, target: {}, effects: {} });
	const own = [ev("ours 1", "2026-12-28T04:00:00", "2027-01-04T04:00:00"), ev("ours 2", "2027-01-04T04:00:00", "2027-01-11T04:00:00")];
	const upstream = [ev("holiday", "2026-12-21T04:00:00", "2026-12-28T04:00:00")];
	expect(gameEvents(upstream, own).map((e) => e.name)).toEqual(["holiday", "ours 1", "ours 2"]);
	// Once pokesleep-tool has the first week (by any name), only our second week is left.
	upstream.push(ev("new year 1st week", "2026-12-28T04:00:00", "2027-01-04T04:00:00"));
	expect(gameEvents(upstream, own).map((e) => e.name)).toEqual(["holiday", "new year 1st week", "ours 2"]);
});
