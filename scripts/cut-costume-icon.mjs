/**
 * Cuts a Pokémon Sleep event costume's icon (Holiday Eevee, …), which pokemondb.net doesn't have since the
 * costumes aren't in the main games, from the name card of a "Pokémon details" screenshot into
 * src/data/pokemon-icons/, with a transparent background, cropped to the Pokémon and padded to a square like
 * the other icons. Add the costume's file name to src/data/pokemonIconSlug.ts so the app uses it.
 *
 * Usage: node scripts/cut-costume-icon.mjs <screenshot.png> <file name, e.g. eevee-holiday>
 *
 * The card's round icon area is found with the screenshot importer's layout detection. Its pale background (and
 * the white around the circle) is removed by flood fill from the edges, so the Pokémon's dark outline stops it;
 * pixels part way between the background and the Pokémon become partly transparent. The grey shadow under the
 * Pokémon is removed with the background.
 *
 * Runs the app's TypeScript through Vite's module loader, so the layout is exactly the importer's.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { createServer } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [file, slug] = process.argv.slice(2);
if (!file || !slug) {
	console.error("Usage: node scripts/cut-costume-icon.mjs <screenshot.png> <file name, e.g. eevee-holiday>");
	process.exit(1);
}

const server = await createServer({ root, configFile: false, server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
let rect;
const png = PNG.sync.read(readFileSync(file));
try {
	const { detectLayout } = await server.ssrLoadModule("/src/ocr/layout.ts");
	rect = detectLayout({ width: png.width, height: png.height, data: png.data }).nameIcon;
} finally {
	await server.close();
}

// The square around the icon's circle, inset a little so the card's border isn't included.
const inset = Math.round(rect.width * 0.03);
const [x0, y0] = [Math.round(rect.x) + inset, Math.round(rect.y) + inset];
const size = Math.round(Math.min(rect.width, rect.height)) - 2 * inset;
const at = (x, y) => ((y0 + y) * png.width + (x0 + x)) * 4;
const rgb = (x, y) => [png.data[at(x, y)], png.data[at(x, y) + 1], png.data[at(x, y) + 2]];

// Background: pale and unsaturated (the circle's cream, the card's white, the shadow's light grey).
const saturation = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
const lightness = ([r, g, b]) => (r + g + b) / 3;
const isBackground = (c) => (lightness(c) > 200 && saturation(c) < 40) || (lightness(c) > 110 && saturation(c) < 22);
// How much of a pixel is background: 1 well inside it, fading to 0 for colours clearly the Pokémon's.
const backgroundShare = (c) => Math.max(0, Math.min(1, Math.min((lightness(c) - 170) / 30, (60 - saturation(c)) / 20)));

const background = new Uint8Array(size * size);
const queue = [];
for (let i = 0; i < size; i++) queue.push([i, 0], [i, size - 1], [0, i], [size - 1, i]);
while (queue.length) {
	const [x, y] = queue.pop();
	if (x < 0 || y < 0 || x >= size || y >= size || background[y * size + x]) continue;
	if (!isBackground(rgb(x, y))) continue;
	background[y * size + x] = 1;
	queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
}

const out = new PNG({ width: size, height: size });
let [bx0, by0, bx1, by1] = [size, size, -1, -1];
for (let y = 0; y < size; y++) {
	for (let x = 0; x < size; x++) {
		const c = rgb(x, y);
		let alpha = 255;
		if (background[y * size + x]) alpha = 0;
		else {
			// The edge next to the background: partly transparent.
			const nearBackground = [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => background[(y + dy) * size + x + dx]));
			if (nearBackground) alpha = Math.round(255 * (1 - backgroundShare(c)));
		}
		const o = (y * size + x) * 4;
		out.data.set([...c, alpha], o);
		if (alpha > 8) [bx0, by0, bx1, by1] = [Math.min(bx0, x), Math.min(by0, y), Math.max(bx1, x), Math.max(by1, y)];
	}
}

// Crop to the Pokémon and centre it in a square, as scripts/fetch-pokemon-icons.ts does.
const side = Math.max(bx1 - bx0, by1 - by0) + 3;
const sq = new PNG({ width: side, height: side });
const ox = Math.floor((side - (bx1 - bx0 + 1)) / 2);
const oy = Math.floor((side - (by1 - by0 + 1)) / 2);
for (let y = by0; y <= by1; y++) {
	for (let x = bx0; x <= bx1; x++) {
		const s = (y * size + x) * 4;
		out.data.copy(sq.data, ((y - by0 + oy) * side + (x - bx0 + ox)) * 4, s, s + 4);
	}
}
const dest = join(root, "src/data/pokemon-icons", `${slug}.png`);
writeFileSync(dest, PNG.sync.write(sq));
console.log(`${dest}: ${side}×${side}`);
