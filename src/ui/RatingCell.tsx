import {
	defaultRatingLevel,
	goldSlotsByRole,
	helpingBonusTeamValueAt,
	type LevelResult,
	type Rating,
	type RatingRole,
	rollSampleSize,
	subSkillSlotsAt,
} from "../core/rating";
import { getLang, type Key, natureLabel, subSkillLabel, t } from "./i18n";
import { ingredientLabel } from "./names";

const roleLabels: Record<RatingRole, Key> = {
	strength: "roleStrength",
	ingredients: "roleIngredients",
	hybrid: "roleHybrid",
	support: "roleSupport",
};

/** A share (0–1) as a percentage with enough digits for small values: 0.0004 → "0.04%", 0.12 → "12%". */
function percent(share: number): string {
	const pct = share * 100;
	const digits = pct < 0.1 ? 2 : pct < 1 ? 1 : 0;
	return `${new Intl.NumberFormat(getLang(), { maximumFractionDigits: digits }).format(pct)}%`;
}

/** "Top 3%"; better than every sampled roll: "Top <0.05%". */
export function topLabel(better: number): string {
	return t("ratingTop", { pct: better > 0 ? percent(better) : `<${percent(1 / rollSampleSize)}` });
}

/** With "Best" chosen: every level's result, e.g. "Best of the levels: Lv60 A Top 5% · Lv70 S Top 2.1% · Lv80 S Top 1.4%". */
export function allLevelsLine(allLevels: LevelResult[] | undefined): string {
	if (!allLevels) return "";
	const list = allLevels.map((r) => `Lv${r.level} ${r.grade} ${topLabel(r.better)}`).join(" · ");
	return `\n${t("ratingAllLevels", { list })}`;
}

/** With "Best" chosen, under the grade: which level it's from, when that isn't Lv60 (the one shown otherwise). */
export function LevelNote(props: { result: { level: number; allLevels?: LevelResult[] } }) {
	const { level, allLevels } = props.result;
	if (!allLevels || level === defaultRatingLevel) return null;
	return <div className="level-note small">{t("ratingAtLevel", { level })}</div>;
}

/**
 * The chance that a new random roll would be better, e.g. "1 in 40 rolls is better", or with the rolls' gold
 * first subskills ({@link goldSlotsByRole}) "1 in 40 rolls with 2 gold is better".
 */
export function oddsLabel(better: number, gold = 0): string {
	const count = (n: number) => new Intl.NumberFormat(getLang()).format(n);
	if (better <= 0) return t(gold ? "ratingOddsNoneGold" : "ratingOddsNone", { n: count(rollSampleSize), gold });
	if (better < 0.5) return t(gold ? "ratingOddsGold" : "ratingOdds", { n: count(Math.round(1 / better)), gold });
	return t(gold ? "ratingOddsShareGold" : "ratingOddsShare", { pct: percent(better), gold });
}

/** For the tooltips: what the rolls' gold first subskills are, on a line of its own; empty without any. */
export function goldRollsLine(gold: number): string {
	return gold === 1 ? `\n${t("rollsGold1")}` : gold > 1 ? `\n${t("rollsGold2")}` : "";
}

/** For the tooltips of strength ratings and ranks: berries count as a favorite (see judgedStrength). */
export const berriesAsFavoriteLine = () => `\n${t("berriesAsFavorite")}`;

/** For the tooltips of ratings and ranks: the Helping Bonus teammates it's judged with, if any (see ratingHelpersOf). */
export const helpersLine = (helpers?: number) => (helpers ? `\n${t("ratingHelpersLine", { n: helpers })}` : "");

/**
 * Grade and rank among random rolls of the same Pokémon, e.g. "A Top 12%", with the odds of a better roll
 * and what the rating measures; the share of the best build and the best build itself are in the tooltip.
 */
export default function RatingCell(props: { rating: Rating | null | undefined }) {
	const { rating } = props;
	if (rating === undefined) return <span className="muted">{t("ratingPending")}</span>;
	if (rating === null) return <span className="muted">–</span>;
	const ing = rating.ingredient && ingredientLabel(rating.ingredient);
	const role = ing
		? t(rating.role === "hybrid" ? "roleHybridOne" : "roleIngredientOne", { ing })
		: t(roleLabels[rating.role]);
	const gold = goldSlotsByRole[rating.role];
	const odds = oddsLabel(rating.better, gold);
	const best = [natureLabel(rating.best.nature), ...rating.best.subSkills.map(subSkillLabel)].join(" · ");
	return (
		<div
			className={`rating rating-${rating.grade.toLowerCase()}`}
			title={`${t("ratingTooltip", {
				role,
				odds,
				n: new Intl.NumberFormat(getLang()).format(rollSampleSize),
				level: rating.level,
				slots: subSkillSlotsAt(rating.level),
				ofBest: Math.floor(rating.ofBest),
				best,
				ingredientNote: ing ? `${t("ratingIngredient", { ing, combo: rating.best.combo ?? "" })}\n` : "",
				helpingBonus: t("ratingHelpingBonus", { pct: Math.round(helpingBonusTeamValueAt(rating.helpers ?? 0) * 100) }),
				benchmark: t(rating.skillMaxed ? "ratingBenchmarkMax" : "ratingBenchmarkOwn", { n: rating.skillLevel }),
			})}${rating.role === "strength" && rating.berriesAsFavorite ? berriesAsFavoriteLine() : ""}${helpersLine(rating.helpers)}${goldRollsLine(gold)}${allLevelsLine(rating.allLevels)}`}
		>
			<strong>{rating.grade}</strong> {topLabel(rating.better)}
			<LevelNote result={rating} />
			{/* Short in the cell, to fit its fixed width; the tooltip says which rolls (with any gold slots). */}
			<div className="small">{oddsLabel(rating.better)}</div>
			<div className="muted small">{role}</div>
		</div>
	);
}
