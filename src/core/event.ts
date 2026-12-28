/**
 * Event bonuses (e.g. "skill trigger ×1.25 and dream shard skills ×1.5 this week"): which one applies, as
 * chosen in the settings. pokesleep-tool's yield model applies an event's effects to helps and skills (see
 * {@link eventParameter}); dish strength and pot size, which this app works out itself, use
 * {@link eventDishMultiplier} and {@link eventPotMultiplier}.
 */
import events, {
	type BonusEffects,
	BonusEventData,
	emptyBonusEffects,
	fillBonusEffects,
	type TargetPokemon,
} from "../vendor/pokesleep-tool/data/events";
import type { StrengthParameter } from "../vendor/pokesleep-tool/util/StrengthParameter";

/** "base": no event; "default": the event running now (from the game data), if any; "custom": the user's own. */
export type EventChoice = "base" | "default" | "custom";

/**
 * A custom event: which Pokémon it applies to (all if empty) and its effects (missing ones have no effect);
 * `basedOn` names the game event it was copied from, if any (e.g. to prepare for next week's).
 */
export interface CustomEvent {
	target: Partial<TargetPokemon>;
	effects: Partial<BonusEffects>;
	basedOn?: string;
}

export const emptyCustomEvent: CustomEvent = { target: {}, effects: {} };

/** The event options as saved with the yield options. */
export interface EventOptions {
	eventBonus?: EventChoice;
	customEvent?: CustomEvent;
}

/**
 * Events announced in the game that pokesleep-tool's list doesn't have yet (its list is fetched daily, see
 * .github/workflows/update-events.yml). Each is dropped once pokesleep-tool has an event overlapping it, so the two
 * never both apply and none of these needs taking out by hand. Times as in pokesleep-tool's list (events start at
 * 04:00).
 */
const ownEvents: BonusEventData[] = (
	[
		{ name: "new year 2027 1st week", start: "2026-12-28T04:00:00", end: "2027-01-04T04:00:00", target: {}, effects: { skillTrigger: 1.25, skillLevel: 1 } },
		{ name: "new year 2027 2nd week", start: "2027-01-04T04:00:00", end: "2027-01-11T04:00:00", target: {}, effects: { dish: 1.25 } },
	] satisfies ConstructorParameters<typeof BonusEventData>[0][]
).map((e) => new BonusEventData(e));

/** Whether a game event is one of ours, not in pokesleep-tool's list (so its yield model doesn't know it by name). */
const isOwnEvent = (name: string) => !events.getBonusByName(name);

/** The game events: pokesleep-tool's, and ours for periods it has no event in yet. */
export function gameEvents(upstream: BonusEventData[] = events.bonus, own: BonusEventData[] = ownEvents): BonusEventData[] {
	const overlaps = (a: BonusEventData, b: BonusEventData) => a.start < b.end && b.start < a.end;
	return [...upstream, ...own.filter((o) => !upstream.some((u) => overlaps(u, o)))];
}
const allEvents = gameEvents();

/** The event running at `now`, from the game data. */
export function currentEvent(now: Date = new Date()): BonusEventData | undefined {
	return allEvents.find((e) => e.start <= now && now < e.end);
}

/** The game events not over yet at `now`: the one running, then those announced, earliest first. */
export function upcomingEvents(now: Date = new Date()): BonusEventData[] {
	return allEvents.filter((e) => now < e.end && e.start < e.end).sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** The game events over at `now`, the latest first (to copy one as a custom event, e.g. last year's). */
export function pastEvents(now: Date = new Date()): BonusEventData[] {
	return allEvents.filter((e) => e.end <= now && e.start < e.end).sort((a, b) => b.start.getTime() - a.start.getTime());
}

/** The first announced game event that hasn't started yet at `now`. */
export function nextEvent(now: Date = new Date()): BonusEventData | undefined {
	return upcomingEvents(now).find((e) => now < e.start);
}

/** The game event with this name. */
export function gameEvent(name: string): BonusEventData | undefined {
	return allEvents.find((e) => e.name === name);
}

/** A game event's name for display: "super skill week part 4" → "Super Skill Week Part 4". */
export function eventTitle(name: string): string {
	return name.replace(/(^|\s)(\p{Ll})/gu, (_, space: string, letter: string) => space + letter.toUpperCase());
}

/**
 * A custom event copied from a game event: its target and the effects it has (only those, so the saved setting
 * stays small). Effects the custom event doesn't apply (berries fixed in some areas) are left out.
 */
export function eventFromGame(event: BonusEventData): CustomEvent {
	const effects: Partial<BonusEffects> = {};
	for (const [key, value] of Object.entries(event.effects) as [keyof BonusEffects, unknown][]) {
		if (key === "fixedAreas" || key === "fixedBerries") continue;
		if (JSON.stringify(value) !== JSON.stringify(emptyBonusEffects[key])) (effects as Record<string, unknown>)[key] = value;
	}
	const target: Partial<TargetPokemon> = {};
	if (event.target?.specialty) target.specialty = event.target.specialty;
	if (event.target?.type?.length) target.type = [...event.target.type];
	return { target, effects, basedOn: event.name };
}

/** The event that applies with these options: its name, target and effects; undefined for none. */
export function activeEvent(
	options: EventOptions,
	now: Date = new Date(),
): { name: string; target: Partial<TargetPokemon>; effects: BonusEffects; end?: Date } | undefined {
	const choice = options.eventBonus ?? "default";
	if (choice === "base") return undefined;
	if (choice === "custom") {
		const custom = options.customEvent ?? emptyCustomEvent;
		return { name: "custom", target: custom.target, effects: fillBonusEffects(custom.effects) };
	}
	const event = currentEvent(now);
	return event && { name: event.name, target: event.target, effects: event.effects, end: event.end };
}

/** The yield model's event parameters for these options. */
export function eventParameter(options: EventOptions, now: Date = new Date()): Partial<StrengthParameter> {
	const event = activeEvent(options, now);
	if (!event) return { event: "none" };
	// pokesleep-tool's events go by name; ours (and the user's custom one) by their target and effects.
	if (event.name !== "custom" && !isOwnEvent(event.name)) return { event: event.name };
	return {
		event: "custom",
		customEventBonus: { target: event.target, effects: { ...event.effects, fixedAreas: [], fixedBerries: [] } },
	};
}

/** Identifies the event that applies (for caches keyed by settings): none, a game event, or custom effects. */
export function eventKey(options: EventOptions, now: Date = new Date()): string {
	const event = activeEvent(options, now);
	if (!event) return "none";
	return event.name === "custom" ? JSON.stringify([event.target, event.effects]) : event.name;
}

/** Dish strength multiplier of the event that applies. */
export function eventDishMultiplier(options: EventOptions, now: Date = new Date()): number {
	return activeEvent(options, now)?.effects.dish ?? 1;
}

/** Pot size multiplier of the event that applies. */
export function eventPotMultiplier(options: EventOptions, now: Date = new Date()): number {
	return activeEvent(options, now)?.effects.potSize ?? 1;
}
