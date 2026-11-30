import Nature from "../vendor/pokesleep-tool/util/Nature";
import { type Key, natureLabel, t } from "./i18n";
import { type NatureStat, StatGlyph } from "./SubSkillGlyph";
import mintIconUrl from "../data/mint-icon.png";

export const statLabels: Record<NatureStat, Key> = {
	"Speed of help": "statHelpSpeed",
	"Energy recovery": "statEnergy",
	"Ingredient finding": "statIngredients",
	"Main skill chance": "statSkill",
	"EXP gains": "statExp",
};

/**
 * The game's mint leaf, as it marks a nature whose effects a Neutralizing Mint removed (cut from a screenshot by
 * scripts/cut-mint-icon.mjs). Decorative unless given a `title`.
 */
export function MintIcon(props: { className?: string; title?: string }) {
	return (
		<img
			src={mintIconUrl}
			className={["mint-icon", props.className].filter(Boolean).join(" ")}
			alt={props.title ?? ""}
			title={props.title}
		/>
	);
}

/**
 * ▲ and the icon of the stat a nature raises, ▼ and the one it lowers (nothing for neutral natures).
 * @param named the icons stand in for the nature's name, so the tooltip names it too.
 * @param minted a Neutralizing Mint removed the effects: they're shown struck through, after a mint leaf.
 */
export function NatureEffects(props: { nature: string; named?: boolean; minted?: boolean }) {
	const nature = new Nature(props.nature);
	if (nature.isNeautral) return null;
	const up = nature.upEffect as NatureStat;
	const down = nature.downEffect as NatureStat;
	const effects = `▲ ${t(statLabels[up])}, ▼ ${t(statLabels[down])}`;
	const described = props.minted ? t("mintedEffects", { effects }) : effects;
	const label = props.named ? `${natureLabel(props.nature)}: ${described}` : described;
	return (
		<span className={`nature-effects${props.minted ? " minted" : ""}`} role="img" aria-label={label} title={label}>
			{props.minted && <MintIcon />}
			<span className="up">
				▲<StatGlyph stat={up} className="stat-icon" />
			</span>
			<span className="down">
				▼<StatGlyph stat={down} className="stat-icon" />
			</span>
		</span>
	);
}
