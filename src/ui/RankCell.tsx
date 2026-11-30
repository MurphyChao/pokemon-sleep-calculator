import type { Rank } from "../core/rank";
import Nature from "../vendor/pokesleep-tool/util/Nature";
import { getLang, ingredientLabel, natureLabel, pokemonLabel, skillLabel, t, typeLabel } from "./i18n";
import { MintIcon, statLabels } from "./NatureEffects";
import type { NatureStat } from "./SubSkillGlyph";
import { allLevelsLine, LevelNote, topLabel } from "./RatingCell";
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
	const unit =
		rank.category.startsWith("strength:")
			? t("rankUnitStrength")
			: rank.category.startsWith("ingredient:")
				? ingredientLabel(rank.category.slice("ingredient:".length))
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
			title={`${t("rankTooltip", {
				value: format(rank.value),
				unit,
				median: format(rank.median),
				best: pokemonLabel(rank.best),
				level: rank.level,
			})}${extra}${allLevelsLine(rank.allLevels)}`}
		>
			<strong>{rank.grade}</strong> {topLabel(rank.better)}
			<LevelNote result={rank} />
			<div className="muted small">
				{/* Phones show the ingredient's icon instead of "Ingredients: <name>" (App.css). */}
				{rank.category.startsWith("ingredient:") && (
					<IngredientIcon
						name={rank.category.slice("ingredient:".length) as IngredientName}
						className="rank-ing-icon"
						decorative
					/>
				)}
				<span className="rank-category">{rankCategoryLabel(rank.category)}</span>
			</div>
			{mint && nature && <MintHint mint={mint} nature={nature} />}
		</div>
	);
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
