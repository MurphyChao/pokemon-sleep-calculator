/**
 * Cuts the game's mint leaf (shown on the nature box's corner when a Neutralizing Mint was used) from a
 * Pokémon details screenshot into src/data/mint-icon.png, with a transparent background.
 *
 * Usage: node scripts/cut-mint-icon.mjs <screenshot.png>
 *   The screenshot must show a minted nature (e.g. screenshots/pokemon/IMG_9032.PNG, 1206 px wide).
 *
 * The leaf is found by its dark green outline (about rgb(50, 184, 51)) around the nature box's top-right corner;
 * everything outside the outline becomes transparent, and the outline's anti-aliased edge is turned from a blend
 * with the white background into partial transparency, so the icon also looks right on dark backgrounds.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2];
if (!file) {
	console.error("Usage: node scripts/cut-mint-icon.mjs <screenshot.png>");
	process.exit(1);
}
const src = PNG.sync.read(readFileSync(file));
const W = src.width;
const px = (x, y) => {
	const i = (y * W + x) * 4;
	return [src.data[i], src.data[i + 1], src.data[i + 2]];
};
const isOutline = (r, g, b) => g > 150 && r < 110 && b < 90 && g - r > 80;
const outline = [50, 184, 51];

// The leaf's outline, searched for around where the game puts it (as in src/ocr/layout.ts, measured from this
// screenshot's nature box); its bounding box plus a pixel.
let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
for (let y = Math.round(W * 1.6); y < Math.min(src.height, Math.round(W * 1.95)); y++) {
	for (let x = Math.round(W * 0.38); x < Math.round(W * 0.5); x++) {
		if (!isOutline(...px(x, y))) continue;
		x0 = Math.min(x0, x);
		x1 = Math.max(x1, x);
		y0 = Math.min(y0, y);
		y1 = Math.max(y1, y);
	}
}
if (x1 < 0) {
	console.error("No mint leaf found: is the nature minted in this screenshot?");
	process.exit(1);
}
[x0, y0, x1, y1] = [x0 - 1, y0 - 1, x1 + 1, y1 + 1];
const w = x1 - x0 + 1;
const h = y1 - y0 + 1;

// Outside: what can be reached from the crop's edge without crossing the outline.
const outside = new Uint8Array(w * h);
const stack = [];
for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
while (stack.length) {
	const i = stack.pop();
	if (outside[i] || isOutline(...px(x0 + (i % w), y0 + Math.floor(i / w)))) continue;
	outside[i] = 1;
	const x = i % w;
	if (x > 0) stack.push(i - 1);
	if (x < w - 1) stack.push(i + 1);
	if (i >= w) stack.push(i - w);
	if (i < w * (h - 1)) stack.push(i + w);
}

const out = new PNG({ width: w, height: h });
for (let i = 0; i < w * h; i++) {
	const [r, g, b] = px(x0 + (i % w), y0 + Math.floor(i / w));
	const o = i * 4;
	if (!outside[i]) {
		out.data.set([r, g, b, 255], o);
		continue;
	}
	// A blend of the outline with white: how much outline it holds is its alpha.
	const share = Math.min(1, Math.max(0, ((255 - r) / (255 - outline[0]) + (255 - b) / (255 - outline[2])) / 2));
	out.data.set(share < 0.08 ? [0, 0, 0, 0] : [...outline, Math.round(share * 255)], o);
}
const dest = join(root, "src/data/mint-icon.png");
writeFileSync(dest, PNG.sync.write(out));
console.log(`Wrote ${dest} (${w}×${h}).`);
