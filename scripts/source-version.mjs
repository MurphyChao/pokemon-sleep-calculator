/**
 * Versions of how results saved in the browser are worked out: a hash of every source file some entry files
 * import, directly or not (their own code, the yield model, the vendored pokesleep-tool code and data).
 * Saved results carry the version, so a change to any of those files (a definition change) starts them over,
 * while a change anywhere else (text, layout) keeps them.
 * - ratingVersion: Rarity and Rank (rating.ts, rank.ts)
 * - energyVersion: the energy solver's results (energyTab.ts)
 * Run directly, it prints each version and the files it covers.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ratingEntries = ["src/core/rating.ts", "src/core/rank.ts"];
export const energyEntries = ["src/core/energyTab.ts"];

/** Relative imports and re-exports, static or dynamic, type-only ones included. */
const importPattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

function resolveImport(from, spec) {
	const base = resolve(dirname(from), spec);
	for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
		if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
	}
	throw new Error(`source-version: can't resolve ${spec} from ${relative(root, from)}`);
}

/** Every file the entries depend on, as paths relative to the repository, sorted. */
export function sourceFiles(entries) {
	const seen = new Set();
	const queue = entries.map((e) => resolve(root, e));
	while (queue.length > 0) {
		const file = queue.pop();
		if (seen.has(file)) continue;
		seen.add(file);
		if (!/\.tsx?$/.test(file)) continue;
		for (const [, spec] of readFileSync(file, "utf8").matchAll(importPattern)) queue.push(resolveImport(file, spec));
	}
	return [...seen].map((f) => relative(root, f)).sort();
}

/** A short hash of those files' paths and contents. */
export function sourceVersion(entries) {
	const hash = createHash("sha256");
	for (const file of sourceFiles(entries)) {
		hash.update(`${file}\0`);
		hash.update(readFileSync(join(root, file)));
		hash.update("\0");
	}
	return hash.digest("hex").slice(0, 16);
}

export const ratingVersion = () => sourceVersion(ratingEntries);
export const energyVersion = () => sourceVersion(energyEntries);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	for (const [name, entries] of [["rating", ratingEntries], ["energy", energyEntries]]) {
		console.log(`${name}: ${sourceVersion(entries)}`);
		for (const file of sourceFiles(entries)) console.log(`  ${file}`);
	}
}
