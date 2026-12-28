import { useState } from "react";
import { createPortal } from "react-dom";
import {
	activeEvent,
	currentEvent,
	type CustomEvent,
	emptyCustomEvent,
	type EventChoice,
	eventFromGame,
	eventTitle,
	gameEvent,
	nextEvent,
	pastEvents,
	upcomingEvents,
} from "../core/event";
import type { YieldOptions } from "../core/yield";
import type { BonusEffects } from "../vendor/pokesleep-tool/data/events";
import { type PokemonSpecialty, type PokemonType, PokemonTypes } from "../vendor/pokesleep-tool/data/pokemons";
import { getLang, ingredientLabel, type Key, t, typeLabel } from "./i18n";
import { TypeIcon } from "./TypeIcon";

const choices: { choice: EventChoice; label: Key }[] = [
	{ choice: "base", label: "eventBase" },
	{ choice: "default", label: "eventDefault" },
	{ choice: "custom", label: "eventCustom" },
];

const specialtyLabels: Record<string, Key> = {
	Berries: "specialtyBerries",
	Ingredients: "specialtyIngredients",
	Skills: "specialtySkills",
};

/** Effects shown and editable, with the values the game's events use; the first is "no effect". */
const editable: { key: keyof BonusEffects; label: Key; values: number[]; add?: boolean }[] = [
	{ key: "skillTrigger", label: "effSkillTrigger", values: [1, 1.25, 1.5] },
	{ key: "skillLevel", label: "effSkillLevel", values: [0, 1, 2, 3, 5], add: true },
	{ key: "berry", label: "effBerry", values: [0, 1], add: true },
	{ key: "ingredient", label: "effIngredient", values: [0, 1, 1.5], add: true },
	{ key: "dreamShard", label: "effDreamShard", values: [1, 1.5, 2] },
	{ key: "ingredientMagnet", label: "effIngredientMagnet", values: [1, 1.5] },
	{ key: "ingredientDraw", label: "effIngredientDraw", values: [1, 1.5] },
	{ key: "skillIngredient", label: "effSkillIngredient", values: [1, 1.25] },
	{ key: "berryBurst", label: "effBerryBurst", values: [1, 1.4] },
	{ key: "dish", label: "effDish", values: [1, 1.1, 1.25, 1.5] },
	{ key: "potSize", label: "effPotSize", values: [1, 1.6, 2] },
];

const amount = (n: number, add?: boolean) => (add ? `+${n}` : `×${n}`);

const dayFormat = () => new Intl.DateTimeFormat(getLang(), { month: "short", day: "numeric" });

/** A game event's dates, e.g. "Dec 7 – 14" (it ends at 4am on the last day). */
const eventDates = (event: { start: Date; end: Date }) => dayFormat().formatRange(event.start, event.end);

/** A past game event's dates with the year, e.g. "Dec 29, 2025 – Jan 4, 2026". */
const pastEventDates = (event: { start: Date; end: Date }) =>
	new Intl.DateTimeFormat(getLang(), { year: "numeric", month: "short", day: "numeric" }).formatRange(event.start, event.end);

/** A game event's name and dates, e.g. "Super Skill Week Part 4 (Dec 7 – 14)". */
const eventLabel = (name: string) => {
	const event = gameEvent(name);
	return event ? `${eventTitle(name)} (${eventDates(event)})` : eventTitle(name);
};

/** The event's effects in words, e.g. "skill rate ×1.25 · dream shard skills ×1.5 · for Skills specialists". */
export function describeEvent(target: CustomEvent["target"], effects: BonusEffects): string {
	const parts = editable
		.filter(({ key, values }) => effects[key] !== values[0])
		.map(({ key, label, add }) => `${t(label)} ${amount(effects[key] as number, add)}`);
	if (effects.extraIng) parts.push(t("effExtraIng", { ing: ingredientLabel(effects.extraIng) }));
	if (effects.carryLimitAdd > 0) parts.push(`${t("effCarryLimit")} +${effects.carryLimitAdd}`);
	if (effects.carryLimitMul !== 1) parts.push(`${t("effCarryLimit")} ×${effects.carryLimitMul}`);
	if (effects.globalCarryLimitAdd > 0) parts.push(`${t("effCarryLimit")} +${effects.globalCarryLimitAdd}`);
	if (parts.length === 0) parts.push(t("effNone"));
	const who = [
		target.specialty && t("eventForSpecialty", { specialty: t(specialtyLabels[target.specialty] ?? "specialtySkills") }),
		target.type?.length && t("eventForType", { type: target.type.map(typeLabel).join(", ") }),
	].filter(Boolean);
	return [...parts, ...who].join(" · ");
}

/**
 * The event bonus setting: no event ("Base"), the one running now ("Default", from the game data), or the
 * user's own ("Custom", edited in a pop-up). Shows what the chosen one does.
 */
export function EventBonusSetting(props: { options: YieldOptions; setOptions: (options: YieldOptions) => void }) {
	const { options, setOptions } = props;
	const [editing, setEditing] = useState(false);
	const choice = options.eventBonus ?? "default";
	const event = activeEvent(options);
	const until = event?.end && dayFormat().format(event.end);
	const basedOn = choice === "custom" && options.customEvent?.basedOn;
	// Under Default, the event coming next too, so it's noticed in time to prepare (and copied with Custom).
	const next = choice === "default" && nextEvent();
	const summary = [
		basedOn && t("eventBasedOn", { name: eventLabel(basedOn) }),
		choice === "base"
			? t("eventSummaryBase")
			: !event
				? t("eventSummaryNone")
				: `${describeEvent(event.target, event.effects)}${until ? ` · ${t("eventUntil", { date: until })}` : ""}`,
		next && t("eventNext", { name: eventTitle(next.name), date: dayFormat().format(next.start) }),
	]
		.filter(Boolean)
		.join(" · ");
	const pick = (next: EventChoice) => {
		if (next === "custom") {
			// A first custom event starts from the one running now, if any.
			const now = currentEvent();
			const customEvent = options.customEvent ?? (now ? eventFromGame(now) : emptyCustomEvent);
			setOptions({ ...options, eventBonus: "custom", customEvent });
			setEditing(true);
		} else {
			setOptions({ ...options, eventBonus: next });
		}
	};
	return (
		<div className="check event-bonus" role="group" aria-labelledby="event-bonus-label">
			<span id="event-bonus-label">{t("eventBonus")}</span>
			<div className="key-levels">
				{choices.map((c) => (
					<button
						type="button"
						key={c.choice}
						className={choice === c.choice ? "" : "secondary"}
						aria-pressed={choice === c.choice}
						onClick={() => pick(c.choice)}
					>
						{t(c.label)}
					</button>
				))}
			</div>
			<span className="event-summary">{summary}</span>
			{/* On the page itself, not inside the settings panel (whose phone styles would apply). */}
			{editing &&
				createPortal(
					<CustomEventDialog
						event={options.customEvent ?? emptyCustomEvent}
						onChange={(customEvent) => setOptions({ ...options, eventBonus: "custom", customEvent })}
						onClose={() => setEditing(false)}
					/>,
					document.body,
				)}
		</div>
	);
}

/** The pop-up for a custom event: which Pokémon it applies to and its effects, saved as they're changed. */
function CustomEventDialog(props: { event: CustomEvent; onChange: (event: CustomEvent) => void; onClose: () => void }) {
	const { event, onChange, onClose } = props;
	const effects = (key: keyof BonusEffects, fallback: number) => (event.effects[key] as number | undefined) ?? fallback;
	const setEffect = (key: keyof BonusEffects, value: number) => onChange({ ...event, effects: { ...event.effects, [key]: value } });
	const types = event.target.type ?? [];
	const now = new Date();
	const upcoming = upcomingEvents(now);
	const past = pastEvents(now);
	/** "Start from": a game event's effects copied in (running, announced or past), or none; then edited as usual. */
	const startFrom = (value: string) => {
		const game = gameEvent(value);
		if (game) onChange(eventFromGame(game));
		else if (value === noEffects) onChange(emptyCustomEvent);
	};
	const setTarget = (target: CustomEvent["target"]) => {
		const next = { ...target };
		if (!next.specialty) delete next.specialty;
		if (!next.type?.length) delete next.type;
		onChange({ ...event, target: next });
	};
	return (
		<div
			className="modal-backdrop"
			onClick={(ev) => {
				if (ev.target === ev.currentTarget) onClose();
			}}
		>
			<div className="modal event-dialog" role="dialog" aria-modal="true" aria-label={t("customEventTitle")}>
				<section className="card">
					<h2>{t("customEventTitle")}</h2>
					<label className="event-start-from">
						{t("eventStartFrom")}
						{/* An action: it copies, so it always shows the prompt (what's copied shows below). */}
						<select value="" onChange={(e) => startFrom(e.target.value)}>
							<option value="" disabled>
								{t("eventStartFromPrompt")}
							</option>
							<option value={noEffects}>{t("eventNoEffects")}</option>
							<optgroup label={t("eventsUpcoming")}>
								{upcoming.length ? (
									upcoming.map((e) => (
										<option key={e.name} value={e.name}>
											{`${eventTitle(e.name)} (${eventDates(e)})${e.start <= now ? ` · ${t("eventNow")}` : ""}`}
										</option>
									))
								) : (
									<option value={noneAnnounced} disabled>
										{t("eventNoneAnnounced")}
									</option>
								)}
							</optgroup>
							{past.length > 0 && (
								<optgroup label={t("eventsPast")}>
									{past.map((e) => (
										<option key={e.name} value={e.name}>
											{`${eventTitle(e.name)} (${pastEventDates(e)})`}
										</option>
									))}
								</optgroup>
							)}
						</select>
					</label>
					<div className="event-fields">
						<label>
							{t("eventAppliesTo")}
							<select
								value={event.target.specialty ?? ""}
								onChange={(e) => setTarget({ ...event.target, specialty: (e.target.value || undefined) as PokemonSpecialty | undefined })}
							>
								<option value="">{t("eventAllPokemon")}</option>
								{Object.entries(specialtyLabels).map(([specialty, label]) => (
									<option key={specialty} value={specialty}>
										{t(label)}
									</option>
								))}
							</select>
						</label>
						{editable.map(({ key, label, values, add }) => (
							<label key={key}>
								<span className="event-field-name">{t(label)}</span>
								<select value={effects(key, values[0])} onChange={(e) => setEffect(key, Number(e.target.value))}>
									{values.map((v) => (
										<option key={v} value={v}>
											{amount(v, add)}
										</option>
									))}
								</select>
							</label>
						))}
						<label>
							<span className="event-field-name">{t("effCarryLimit")}</span>
							<input
								type="number"
								min={0}
								max={100}
								value={effects("carryLimitAdd", 0)}
								onChange={(e) => setEffect("carryLimitAdd", Math.max(0, Math.round(Number(e.target.value) || 0)))}
							/>
						</label>
					</div>
					<div className="event-types" role="group" aria-label={t("eventTypes")}>
						<span className="field-label">{t("eventTypes")}</span>
						<button
							type="button"
							className={types.length === 0 ? "filter-all" : "filter-all secondary"}
							aria-pressed={types.length === 0}
							onClick={() => setTarget({ ...event.target, type: [] })}
						>
							{t("filterAll")}
						</button>
						{PokemonTypes.map((type: PokemonType) => {
							const on = types.includes(type);
							return (
								<button
									type="button"
									key={type}
									className={`filter-choice${on ? " selected" : types.length === 0 ? "" : " dim"}`}
									aria-pressed={on}
									aria-label={typeLabel(type)}
									title={typeLabel(type)}
									onClick={() =>
										setTarget({ ...event.target, type: on ? types.filter((x) => x !== type) : [...types, type] })
									}
								>
									<TypeIcon type={type} decorative />
								</button>
							);
						})}
					</div>
					<p className="muted small">
						{[event.basedOn && t("eventBasedOn", { name: eventLabel(event.basedOn) }), describeEvent(event.target, fillEffects(event.effects))]
							.filter(Boolean)
							.join(" · ")}
					</p>
					<div className="actions">
						<button type="button" onClick={onClose}>
							{t("close")}
						</button>
					</div>
				</section>
			</div>
		</div>
	);
}

/** The "Start from" choice that clears every effect. */
const noEffects = "(none)";
/** The disabled placeholder in "Start from" when no event is announced. */
const noneAnnounced = "(none announced)";

/** A custom event's effects with the unset ones filled in (no effect). */
function fillEffects(effects: Partial<BonusEffects>): BonusEffects {
	return activeEvent({ eventBonus: "custom", customEvent: { target: {}, effects } })?.effects as BonusEffects;
}
