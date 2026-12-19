import { useMemo, useRef, useState } from "react";
import type { BoxEntry } from "../core/box";
import { BoxFileError, type ImportedBox, planImport, readIqdoohExport } from "../core/boxImport";
import { PokemonIcon } from "./PokemonIcon";
import TableHelp from "./TableHelp";
import { pokemonLabel, t } from "./i18n";

/**
 * Adds the Pokémon from another site's box export (iqdooh.top) that the box doesn't have yet. Shows what the
 * file holds and what would be added before anything changes.
 */
export default function BoxFileImport(props: { box: BoxEntry[]; setBox: (box: BoxEntry[]) => void }) {
	const { box, setBox } = props;
	const [read, setRead] = useState<ImportedBox | undefined>();
	const [message, setMessage] = useState<{ text: string; error?: boolean } | undefined>();
	const fileInput = useRef<HTMLInputElement>(null);
	// Ids are given only when adding; the preview's are placeholders.
	const plan = useMemo(() => read && planImport(box, read.pokemon.map((p) => p.entry), () => ""), [box, read]);

	const open = async (file: File) => {
		setMessage(undefined);
		setRead(undefined);
		try {
			setRead(readIqdoohExport(await file.text()));
		} catch (e) {
			if (!(e instanceof BoxFileError)) console.error(e);
			setMessage({ text: t("boxFileNotRecognized"), error: true });
		}
	};
	const add = () => {
		if (!read) return;
		const done = planImport(box, read.pokemon.map((p) => p.entry), () => crypto.randomUUID());
		setBox(done.box);
		setRead(undefined);
		setMessage({ text: t("boxFileAdded", { n: done.added.length }) });
	};
	const names = (list: string[]) => list.join(", ");
	const formGuessed = read?.pokemon.filter((p) => p.formGuessed).map((p) => pokemonLabel(p.entry.pokemonName)) ?? [];
	const unknownSubSkills = [...new Set(read?.pokemon.flatMap((p) => p.unknownSubSkills ?? []) ?? [])];

	return (
		<section className="card box-file-import">
			<h2>{t("boxFileTitle")}</h2>
			<TableHelp label={t("importHowItWorks")}>{t("boxFileHelp")}</TableHelp>
			<div className="drop-zone">
				<button type="button" onClick={() => fileInput.current?.click()}>
					{t("chooseBoxFile")}
				</button>
				<span className="muted small">{t("boxFileFrom")}</span>
				<input
					ref={fileInput}
					type="file"
					accept="application/json,.json"
					hidden
					aria-label={t("chooseBoxFile")}
					onChange={(e) => {
						const file = e.target.files?.[0];
						e.target.value = "";
						if (file) void open(file);
					}}
				/>
			</div>
			{message && <p className={message.error ? "error small" : "small"}>{message.text}</p>}
			{read && plan && (
				<div className="box-file-plan">
					<p>
						{t("boxFileSummary", {
							total: read.pokemon.length + read.unknown.length,
							added: plan.added.length,
							inBox: plan.inBox,
						})}
					</p>
					{read.unknown.length > 0 && <p className="muted small">{t("boxFileUnknown", { names: names(read.unknown) })}</p>}
					{formGuessed.length > 0 && <p className="muted small">{t("boxFileFormGuessed", { names: names(formGuessed) })}</p>}
					{unknownSubSkills.length > 0 && (
						<p className="muted small">{t("boxFileUnknownSubSkills", { names: names(unknownSubSkills) })}</p>
					)}
					{plan.added.length > 0 && (
						<ul className="box-file-new">
							{plan.added.map((e, i) => (
								<li key={i}>
									<PokemonIcon name={e.pokemonName} />
									{pokemonLabel(e.pokemonName)} <span className="muted">Lv{e.level}</span>
								</li>
							))}
						</ul>
					)}
					<div className="row-actions">
						{plan.added.length > 0 ? (
							<button type="button" onClick={add}>
								{t("boxFileAdd", { n: plan.added.length })}
							</button>
						) : (
							<span className="muted">{t("boxFileNothingNew")}</span>
						)}
						<button type="button" className="secondary" onClick={() => setRead(undefined)}>
							{t("cancel")}
						</button>
					</div>
				</div>
			)}
		</section>
	);
}
