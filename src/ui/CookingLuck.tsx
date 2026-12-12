import { useEffect, useRef, useState } from "react";
import { type CookingLog, isSunday, type Meal, weekStats } from "../core/cooking";
import { type LuckPoint, longestDrySpell, luckPercentile, weekLuck } from "../core/cookingLuck";
import { recipes } from "../core/recipes";
import { getLang, type Key, recipeLabel, t } from "./i18n";

const mealLabels: Record<Meal, Key> = { 0: "mealBreakfast", 1: "mealLunch", 2: "mealDinner" };
const recipeById = new Map(recipes.map((r) => [r.id, r]));
const dishName = (id: string | undefined) => {
	const r = id ? recipeById.get(id) : undefined;
	return r ? recipeLabel(r) : "?";
};
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const dayLabel = (day: string, opts: Intl.DateTimeFormatOptions) => {
	const [y, m, d] = day.split("-").map(Number);
	return new Date(y, m - 1, d).toLocaleDateString(getLang(), opts);
};

type Measure = "tasty" | "bonus";

/** What a measure reads off a point: the actual running total, the expected one and its variance. */
const measures: Record<Measure, { actual: (p: LuckPoint) => number; expected: (p: LuckPoint) => number; variance: (p: LuckPoint) => number; format: (n: number) => string }> = {
	tasty: { actual: (p) => p.tasty, expected: (p) => p.expectedTasty, variance: (p) => p.varianceTasty, format: (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1)) },
	bonus: { actual: (p) => p.bonus, expected: (p) => p.expectedBonus, variance: (p) => p.varianceBonus, format: fmt },
};

/** Round axis steps: 1, 2 or 5 times a power of ten, about 4 of them up to `max`. */
function niceStep(max: number): number {
	const raw = Math.max(max, 1) / 4;
	const pow = 10 ** Math.floor(Math.log10(raw));
	return [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
}

/** Meal slots in a week. */
const slots = 21;

/** The width of an element in pixels, kept up to date (640 until measured, and where it can't be). */
function useWidth(ref: React.RefObject<HTMLElement | null>): number {
	const [width, setWidth] = useState(640);
	useEffect(() => {
		const el = ref.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return width;
}

/**
 * The week's Extra Tasty luck as a chart: the running count of Extra Tasty dishes (or the energy they added)
 * against what each meal's chance gives on average, with the usual range (±1 standard deviation) shaded.
 */
function LuckChart(props: { points: LuckPoint[]; measure: Measure }) {
	const { points, measure } = props;
	const m = measures[measure];
	const [hover, setHover] = useState<number | undefined>();
	// Drawn at the plot's own width in pixels, so text stays its size on a phone.
	const plotRef = useRef<HTMLDivElement>(null);
	const W = useWidth(plotRef);
	const H = W < 480 ? 180 : 220;
	const pad = { left: W < 480 ? 40 : 52, right: 12, top: 12, bottom: 26 };
	const xOf = (i: number) => pad.left + ((i + 0.5) / slots) * (W - pad.left - pad.right);
	const last = points.reduce((a, p, i) => (p.record ? i : a), -1);
	const shown = points.slice(0, last + 1);
	const sd = (p: LuckPoint) => Math.sqrt(m.variance(p));
	const top = Math.max(1, ...shown.map((p) => Math.max(m.actual(p), m.expected(p) + sd(p))));
	const step = niceStep(top);
	const yMax = Math.ceil(top / step) * step;
	const yOf = (v: number) => pad.top + (1 - v / yMax) * (H - pad.top - pad.bottom);
	const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);

	// Running totals start at 0 before the first meal, then change at each meal.
	const start = `${pad.left},${yOf(0)}`;
	const actualPath = `M${start}${shown.map((p, i) => ` H${xOf(i)} V${yOf(m.actual(p))}`).join("")}`;
	const expectedPath = `M${start}${shown.map((p, i) => ` L${xOf(i)},${yOf(m.expected(p))}`).join("")}`;
	const upper = shown.map((p, i) => `${xOf(i)},${yOf(m.expected(p) + sd(p))}`);
	const lower = shown.map((p, i) => `${xOf(i)},${yOf(Math.max(0, m.expected(p) - sd(p)))}`).reverse();
	const band = `M${start} L${upper.join(" L")} L${lower.join(" L")} Z`;

	const pick = (e: React.PointerEvent<SVGSVGElement>) => {
		const box = e.currentTarget.getBoundingClientRect();
		const x = ((e.clientX - box.left) / box.width) * W;
		const i = Math.floor(((x - pad.left) / (W - pad.left - pad.right)) * slots);
		setHover(i >= 0 && i <= last ? i : undefined);
	};
	const h = hover !== undefined ? points[hover] : undefined;
	const lastPoint = shown[shown.length - 1];

	return (
		<div className="luck-chart">
			<div className="luck-legend">
				<span>
					<svg width="18" height="8" aria-hidden="true">
						<line x1="0" y1="4" x2="18" y2="4" className="luck-actual" />
					</svg>
					{t("luckActual")} <strong>{m.format(m.actual(lastPoint))}</strong>
				</span>
				<span>
					<svg width="18" height="8" aria-hidden="true">
						<line x1="0" y1="4" x2="18" y2="4" className="luck-expected" />
					</svg>
					{t("luckExpected")} <strong>{m.format(m.expected(lastPoint))}</strong>
				</span>
				<span>
					<svg width="14" height="10" aria-hidden="true">
						<rect width="14" height="10" rx="2" className="luck-band" />
					</svg>
					{t("luckRange")}
				</span>
			</div>
			<div className="luck-plot" ref={plotRef}>
				<svg
					viewBox={`0 0 ${W} ${H}`}
					role="img"
					aria-label={t(measure === "tasty" ? "luckChartTasty" : "luckChartBonus", {
						n: m.format(m.actual(lastPoint)),
						e: m.format(m.expected(lastPoint)),
					})}
					onPointerMove={pick}
					onPointerDown={pick}
					onPointerLeave={() => setHover(undefined)}
				>
					{ticks.map((v) => (
						<g key={v}>
							<line x1={pad.left} x2={W - pad.right} y1={yOf(v)} y2={yOf(v)} className="luck-grid" />
							<text x={pad.left - 6} y={yOf(v)} className="luck-axis" textAnchor="end" dominantBaseline="middle">
								{measure === "bonus" && v >= 1000 ? `${v / 1000}k` : v}
							</text>
						</g>
					))}
					{points
						.filter((_, i) => i % 3 === 0)
						.map((p, d) => (
							<text key={p.day} x={xOf(d * 3 + 1)} y={H - 8} className={`luck-axis${isSunday(p.day) ? " luck-sunday" : ""}`} textAnchor="middle">
								{dayLabel(p.day, { weekday: "short" })}
							</text>
						))}
					{last >= 0 && (
						<>
							<path d={band} className="luck-band" />
							<path d={expectedPath} className="luck-expected" fill="none" />
							<path d={actualPath} className="luck-actual" fill="none" />
							{shown.map((p, i) =>
								p.record?.extraTasty ? <circle key={i} cx={xOf(i)} cy={yOf(m.actual(p))} r="4" className="luck-dot" /> : null,
							)}
						</>
					)}
					{h && hover !== undefined && <line x1={xOf(hover)} x2={xOf(hover)} y1={pad.top} y2={H - pad.bottom} className="luck-crosshair" />}
				</svg>
				{h && hover !== undefined && (
					<div
						className="luck-tooltip"
						style={{
							left: `${(xOf(hover) / W) * 100}%`,
							transform: `translateX(${hover > slots / 2 ? "calc(-100% - 8px)" : "8px"})`,
						}}
					>
						<div className="muted small">
							{dayLabel(h.day, { weekday: "short", month: "numeric", day: "numeric" })} · {t(mealLabels[h.meal])}
						</div>
						{h.record ? (
							<div>
								{h.record.extraTasty && "★ "}
								{dishName(h.record.recipeId)}
								{" · "}
								{t("luckChance", { pct: Math.round(h.chance * 100) })}
							</div>
						) : (
							<div className="muted">{t("luckNotLogged")}</div>
						)}
						<div>
							{t("luckSoFar", { n: m.format(m.actual(h)), e: m.format(m.expected(h)) })}
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

/** Short remarks on the week's luck, from its numbers. */
export function luckComments(log: CookingLog, monday: string): string[] {
	const points = weekLuck(log, monday);
	const cooked = points.filter((p) => p.record);
	if (cooked.length === 0) return [];
	const end = points[points.length - 1];
	const out: string[] = [];
	const n = end.tasty;
	const e = end.expectedTasty.toFixed(1);
	const pct = luckPercentile(
		cooked.map((p) => p.chance),
		n,
	);
	if (pct >= 0.8) out.push(t("luckLucky", { n, e, pct: Math.round(pct * 100) }));
	else if (pct <= 0.2) out.push(t("luckUnlucky", { n, e, pct: Math.max(1, Math.round(pct * 100)) }));
	else out.push(t("luckAverage", { n, e }));
	const dry = longestDrySpell(points);
	if (dry.length >= 4) out.push(t(dry.ongoing ? "luckDryOngoing" : "luckDry", { n: dry.length }));
	if (end.expectedBonus > 0) out.push(t("luckBonus", { n: fmt(end.bonus), e: fmt(end.expectedBonus) }));
	const sunday = cooked.filter((p) => isSunday(p.day) && p.record?.extraTasty);
	if (sunday.length > 0) out.push(t("luckSunday", { n: sunday.length }));
	const stats = weekStats(log, monday);
	const noPot = stats.cooked - stats.withBonus;
	if (noPot > 0) out.push(t("luckNoPot", { n: noPot }));
	return out;
}

/** The bottom of the cooking log's week: remarks on its luck, and the chart. */
export default function CookingLuck(props: { log: CookingLog; monday: string }) {
	const [measure, setMeasure] = useState<Measure>("tasty");
	const points = weekLuck(props.log, props.monday);
	if (!points.some((p) => p.record)) return null;
	const comments = luckComments(props.log, props.monday);
	return (
		<div className="cooking-luck">
			<div className="luck-head">
				<h3>{t("luckTitle")}</h3>
				<div className="key-levels" role="group" aria-label={t("luckTitle")}>
					{(["tasty", "bonus"] as const).map((k) => (
						<button key={k} type="button" className={measure === k ? "" : "secondary"} aria-pressed={measure === k} onClick={() => setMeasure(k)}>
							{t(k === "tasty" ? "luckMeasureTasty" : "luckMeasureBonus")}
						</button>
					))}
				</div>
			</div>
			<ul className="luck-comments">
				{comments.map((c) => (
					<li key={c}>{c}</li>
				))}
			</ul>
			<LuckChart points={points} measure={measure} />
		</div>
	);
}
