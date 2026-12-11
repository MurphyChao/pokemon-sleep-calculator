import { categoryGoldSlots, categoryIngredient, type HybridSlots, type Rank, standardAt } from "../core/rank";
import Nature from "../vendor/pokesleep-tool/util/Nature";
import { getLang, ingredientLabel, natureLabel, pokemonLabel, skillLabel, subSkillLabel, t, typeLabel } from "./i18n";
import { MintIcon, statLabels } from "./NatureEffects";
import type { NatureStat } from "./SubSkillGlyph";
import { allLevelsLine, berriesAsFavoriteLine, goldRollsLine, helpersLine, LevelNote, topLabel } from "./RatingCell";
import { IngredientIcon } from "./IngredientIcons";
import type { IngredientName } from "../vendor/pokesleep-tool/data/pokemons";

const format = (v: number) =>
	new Intl.NumberFormat(getLang(), { maximumFractionDigits: v >= 100 ? 0 : 1 }).format(v);

/** What a rank category is called, e.g. "Strength: Grass", "Ingredients: Fancy Apple" or "Skill: Energy for Everyone S". */
export function rankCategoryLabel(category: string): string {
	if (category.startsWith("strength:")) return t("rankStrength", { type: typeLabel(category.slice("strength:".length)) });
	if (category.startsWith("ingredient:")) {
		return t("rankIngredient", { ing: ingredientLabel(category.slice("ingredient:".length)) });
	}
	const hybridIngredient = category.startsWith("hybrid:") ? categoryIngredient(category) : undefined;
	if (hybridIngredient) return t("rankHybrid", { ing: ingredientLabel(hybridIngredient) });
	return t("rankSkill", { skill: skillLabel(category.replace(/^skill:/, "")) });
}

/**
 * Grade and rank against random rolls of the best species in the same category, e.g. "S Top 2% · Strength:
 * Grass", with the daily value, the species and its rolls' median in the tooltip. Undefined: the
 * population is still being built ("Rank…"); null: can't be ranked.
 */
export default function RankCell(props: {
	rank: Rank | null | undefined;
	/** Its rank with a Neutralizing Mint, when that would be S: shown as a suggestion under the rank. */
	mint?: Rank;
	/** The Pokémon's nature, to say in the suggestion what the mint would remove. */
	nature?: string;
}) {
	const { rank, mint, nature } = props;
	if (rank === undefined) return <span className="muted">{t("rankPending")}</span>;
	if (rank === null) return <span className="muted">–</span>;
	const ingredient = categoryIngredient(rank.category);
	const unit = rank.category.startsWith("strength:")
		? t("rankUnitStrength")
		: ingredient
			? ingredientLabel(ingredient)
			: t("rankUnitSkill");
	const credit = rank.skillCredit;
	const extra =
		(credit
			? `\n${t(
					credit.ingredients !== undefined
						? "rankSkillCreditIngredients"
						: rank.category.startsWith("strength:")
							? "rankSkillCreditStrength"
							: "rankSkillCredit",
					{
						skill: skillLabel(credit.skill),
						n: format(credit.amount),
						count: format(credit.ingredients ?? 0),
						ing: unit,
						share: `${Math.round(credit.share * 100)}%`,
						best: pokemonLabel(credit.best),
						gatherer: pokemonLabel(rank.best),
					},
				)}`
			: "") +
		(rank.ingredientStrength !== undefined
			? `\n${t("rankIngredientStrength", { n: format(rank.ingredientStrength) })}`
			: "");
	return (
		<div
			className={`rating rank rating-${rank.grade.toLowerCase()}`}
			title={`${t(rank.category.startsWith("hybrid:") ? "rankTooltipHybrid" : "rankTooltip", {
				value: format(rank.value),
				unit,
				median: format(rank.median),
				best: pokemonLabel(rank.best),
				level: rank.level,
			})}${rank.category.startsWith("strength:") && rank.berriesAsFavorite ? berriesAsFavoriteLine() : ""}${helpersLine(rank.helpers)}${goldRollsLine(categoryGoldSlots(rank.category))}${extra}${rank.slots ? `\n\n${slotsDetail(rank.slots)}` : ""}${allLevelsLine(rank.allLevels)}`}
		>
			<strong>{rank.grade}</strong> {topLabel(rank.better)}
			<LevelNote result={rank} />
			<div className="muted small">
				{/* Phones show the ingredient's icon instead of "Ingredients: <name>" (App.css). */}
				{ingredient && <IngredientIcon name={ingredient as IngredientName} className="rank-ing-icon" decorative />}
				<span className="rank-category">{rankCategoryLabel(rank.category)}</span>
			</div>
			{rank.slots && <div className="slots-line small">{t("hybridSlotsShort", { n: formatSlots(rank.slots.total) })}</div>}
			{mint && nature && <MintHint mint={mint} nature={nature} />}
		</div>
	);
}

const formatSlots = (n: number) => new Intl.NumberFormat(getLang(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * A hybrid's two jobs against standard specialists, e.g. "Avocado: 101% of a standard Crustle · Extra Tasty (Tasty
 * Chance S): 41% of a standard Dedenne = 1.42 slots of work", with its species' range and what "standard" means.
 */
function slotsDetail(s: HybridSlots): string {
	return t("hybridSlotsDetail", {
		ing: ingredientLabel(s.ingredient),
		ingShare: pct(s.ingredientShare),
		ingBest: pokemonLabel(s.ingredientBest),
		skill: skillLabel(s.skill),
		skillShare: pct(s.skillShare),
		skillBest: pokemonLabel(s.skillBest),
		total: formatSlots(s.total),
		plain: formatSlots(s.plain),
		best: formatSlots(s.best),
		level: s.level,
		ingStd: standardAt("ingredients", s.level).map(subSkillLabel).join(" + "),
		skillStd: standardAt("skill", s.level).map(subSkillLabel).join(" + "),
	});
}

/** "Mint → S Top 2%": a Neutralizing Mint would raise the Pokémon to Rank S; the tooltip says what it would remove. */
function MintHint(props: { mint: Rank; nature: string }) {
	const n = new Nature(props.nature);
	const tip = t("mintSuggestTooltip", {
		nature: natureLabel(props.nature),
		down: t(statLabels[n.downEffect as NatureStat]),
		up: t(statLabels[n.upEffect as NatureStat]),
		grade: props.mint.grade,
		top: topLabel(props.mint.better),
		category: rankCategoryLabel(props.mint.category),
	});
	return (
		// Its own tooltip (the cell's explains the rank itself).
		<div className="mint-hint" title={tip} aria-label={tip}>
			<MintIcon /> {t("mintSuggest", { grade: props.mint.grade, top: topLabel(props.mint.better) })}
			{/* With "Best": the level it's at, unless Lv60. */}
			{props.mint.allLevels && props.mint.level !== 60 && ` · Lv${props.mint.level}`}
		</div>
	);
}
