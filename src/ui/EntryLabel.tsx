import { type BoxEntry, isMinted, subSkillLevels } from "../core/box";
import Nature from "../vendor/pokesleep-tool/util/Nature";
import { IngredientIcons } from "./IngredientIcons";
import { NatureEffects } from "./NatureEffects";
import { PokemonIcon } from "./PokemonIcon";
import type { EntryLabelParts } from "./names";
import { SubSkillIcons } from "./SubSkillIcons";

/**
 * A box entry's label with the nature and subskills that tell it apart (see buildEntryLabelParts)
 * drawn as icons; a neutral nature, having no effects to draw, keeps its name.
 */
export function EntryLabel(props: { entry: BoxEntry | undefined; parts: EntryLabelParts | undefined }) {
	const { entry, parts } = props;
	if (!entry || !parts) return null;
	const hasSubSkills = subSkillLevels.some((lv) => entry.subSkills[lv]);
	return (
		<>
			{parts.text}
			{parts.detail && (
				// Wrapped so phones can put it on a smaller second line (App.css).
				<span className="entry-detail">
					<span className="sep"> · </span>
					{new Nature(entry.nature).isNeautral ? parts.detail.nature : <NatureEffects nature={entry.nature} named minted={isMinted(entry)} />}
					{hasSubSkills && (
						<>
							<span className="sep"> · </span>
							<SubSkillIcons entry={entry} />
						</>
					)}
				</span>
			)}
			{parts.nth && ` #${parts.nth}`}
		</>
	);
}

/**
 * EntryLabel after the Pokémon's icon and followed by its ingredient icons, all on one line, for use
 * within sentences and dropdowns.
 */
export function InlineEntry(props: { entry: BoxEntry | undefined; parts: EntryLabelParts | undefined }) {
	return (
		<span className="inline-entry">
			{props.entry && <PokemonIcon name={props.entry.pokemonName} className="small" />}
			<EntryLabel entry={props.entry} parts={props.parts} />
			{props.entry && (
				<>
					{" "}
					<IngredientIcons entry={props.entry} />
				</>
			)}
		</span>
	);
}

/** EntryLabel with the entry's ingredient icons underneath, for table cells. */
export function EntryName(props: { entry: BoxEntry | undefined; parts: EntryLabelParts | undefined }) {
	return (
		<>
			<EntryLabel entry={props.entry} parts={props.parts} />
			{props.entry && (
				<div>
					<IngredientIcons entry={props.entry} />
				</div>
			)}
		</>
	);
}
