import Nature from "../vendor/pokesleep-tool/util/Nature";
import { type Key, natureLabel, t } from "./i18n";
import { type NatureStat, StatGlyph } from "./SubSkillGlyph";

export const statLabels: Record<NatureStat, Key> = {
	"Speed of help": "statHelpSpeed",
	"Energy recovery": "statEnergy",
	"Ingredient finding": "statIngredients",
	"Main skill chance": "statSkill",
	"EXP gains": "statExp",
};

/** A mint leaf, as the game marks a nature whose effects a Neutralizing Mint removed. */
export function MintIcon(props: { className?: string; title?: string }) {
	return (
		<svg
			viewBox="0 0 16 16"
			className={["mint-icon", props.className].filter(Boolean).join(" ")}
			role={props.title ? "img" : undefined}
			aria-label={props.title}
			aria-hidden={props.title ? undefined : true}
		>
			{props.title && <title>{props.title}</title>}
			<path d="M8 15C8 11 8.5 7 12.5 2.5 14.5 7 12.5 12 8 15Z" fill="#69db7c" stroke="#2b8a3e" strokeWidth="1" strokeLinejoin="round" />
			<path d="M8 15C7 11.5 4.5 9.5 1.5 9 2 12.5 4.5 14.5 8 15Z" fill="#8ce99a" stroke="#2b8a3e" strokeWidth="1" strokeLinejoin="round" />
			<path d="M8 15C9 11 10.5 7.5 12.5 2.5" fill="none" stroke="#2b8a3e" strokeWidth="0.8" strokeLinecap="round" />
		</svg>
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
