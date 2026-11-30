/**
 * Builds the cross-species rank's tables (src/core/rank.ts) for the app's default settings, at each level
 * Rarity and Rank can judge at (60, 70, 80), into src/data/rank-tables-<level>.json, so ranks with those
 * settings show up instantly: each category's best species and its random rolls, drawn as the rating draws
 * them. For other settings the browser builds the same tables itself (ui/useRankTables.ts), with the same code.
 *
 * Run after syncing new Pokémon from upstream or changing how the rank measures: npm run build-rank-tables
 * (or only some levels: npm run build-rank-tables -- 60 70).
 * Runs the app's TypeScript through Vite's module loader, so it uses exactly the app's code.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const server = await createServer({ root, configFile: false, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
	const { buildRankTables, rankOptions, rankStrengthOptions } = await server.ssrLoadModule("/src/core/rank.ts");
	const { ratingLevels } = await server.ssrLoadModule("/src/core/rating.ts");
	const levels = process.argv.length > 2 ? process.argv.slice(2).map(Number) : ratingLevels;
	for (const level of levels) {
		if (!ratingLevels.includes(level)) throw new Error(`Not a level Rarity and Rank judge at: ${level}`);
		const out = join(root, `src/data/rank-tables-${level}.json`);
		const started = Date.now();
		const note = `Each category's best species under the default settings, judged at Lv${level}, with the rating's random rolls; made by scripts/build-rank-tables.mjs`;
		const tables = buildRankTables({ ...rankOptions, ratingLevel: level }, rankStrengthOptions, note);
		writeFileSync(out, `${JSON.stringify(tables)}\n`);
		for (const [category, t] of Object.entries(tables.categories)) {
			console.log(`Lv${level} ${category.padEnd(40)} ${t.best.padEnd(24)} median ${t.median}  (${t.v.length} distinct values)`);
		}
		console.log(`${((Date.now() - started) / 1000).toFixed(1)} s → ${out}`);
	}
} finally {
	await server.close();
}
