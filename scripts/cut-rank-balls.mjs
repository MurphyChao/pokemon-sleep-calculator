/**
 * Cuts the four research-rank balls (Basic, Great, Ultra, Master) from the game's ball biscuit item screenshots into
 * src/data/rank-balls/<rank>.png, 48×48 with a transparent background: the ball only, without the biscuit around it.
 *
 * Usage: node scripts/cut-rank-balls.mjs <Poké Biscuit> <Great Biscuit> <Ultra Biscuit> <Master Biscuit>
 *   Each an item details screenshot of that biscuit (e.g. screenshots/ball/IMG_9796.PNG, IMG_9795, IMG_9794, IMG_9793,
 *   1206 px wide).
 *
 * The biscuit is found by its brown rim (about rgb(170, 77, 3)) around the middle of the screen; the ball is the circle
 * 0.69 of the rim's radius (58 px of 84 at 1206 px wide) about the rim's centre, inside the biscuit's gold ring. Each
 * output pixel averages 6×6 bilinear samples, and its opacity is the share of them inside the circle (an anti-aliased
 * edge).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = process.argv.slice(2);
if (files.length !== 4) {
	console.error("Usage: node scripts/cut-rank-balls.mjs <Poké Biscuit> <Great Biscuit> <Ultra Biscuit> <Master Biscuit>");
	process.exit(1);
}
/** 0 at or below `a`, 1 at or above `b`, linear between. */
const ramp = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/**
 * The biscuit prints the ball in warm, sepia-like tones: its band and button rim brown (#6d573b), the white half's
 * shading peach (#f2d5be), the Ultra Ball's black top olive (#b1a371). Those dull oranges and olives (hue 15–55°,
 * saturation under 0.5) lose 90% of their saturation, keeping their HSV value, so they come out grey and white as on
 * the balls themselves; the balls' own colours (red #ff7741, blue #47c2ff, yellow #ffef49, purple and pink) are
 * saturated or of other hues and stay. The hue and saturation limits fade over 8° and 0.15 so no edge appears.
 */
function neutral([r, g, b]) {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	if (max === 0 || max === min) return [r, g, b];
	const s = (max - min) / max;
	const d = max - min;
	let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	h = (h * 60 + 360) % 360;
	const w = Math.min(ramp(h, 7, 15), 1 - ramp(h, 55, 63)) * (1 - ramp(s, 0.5, 0.65));
	const s2 = s * (1 - 0.9 * w);
	// Same hue and value, the new saturation: each channel keeps its place between min and max.
	const min2 = max * (1 - s2);
	return [r, g, b].map((v) => max - ((max - v) / d) * (max - min2));
}

const size = 48;
const samples = 6;
const outDir = join(root, "src/data/rank-balls");
mkdirSync(outDir, { recursive: true });

for (const [rank, file] of ["basic", "great", "ultra", "master"].map((r, i) => [r, files[i]])) {
	const src = PNG.sync.read(readFileSync(file));
	const W = src.width;
	const at = (x, y, c) => src.data[(y * W + x) * 4 + c];
	const isRim = (x, y) => Math.abs(at(x, y, 0) - 170) < 12 && Math.abs(at(x, y, 1) - 77) < 14 && at(x, y, 2) < 30;

	// The rim's bounding box, searched for where the item screen draws the biscuit (measured at 1206 px wide).
	let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
	for (let y = Math.round(W * 0.5); y < Math.round(W * 0.78); y++) {
		for (let x = Math.round(W * 0.35); x < Math.round(W * 0.65); x++) {
			if (!isRim(x, y)) continue;
			x0 = Math.min(x0, x);
			x1 = Math.max(x1, x);
			y0 = Math.min(y0, y);
			y1 = Math.max(y1, y);
		}
	}
	if (x1 < 0) throw new Error(`${file}: no biscuit rim found`);
	const cx = (x0 + x1) / 2;
	const cy = (y0 + y1) / 2;
	const R = ((x1 - x0 + y1 - y0) / 4) * (58 / 84);

	const bilinear = (x, y, c) => {
		const xa = Math.floor(x);
		const ya = Math.floor(y);
		const fx = x - xa;
		const fy = y - ya;
		const top = at(xa, ya, c) * (1 - fx) + at(xa + 1, ya, c) * fx;
		const bottom = at(xa, ya + 1, c) * (1 - fx) + at(xa + 1, ya + 1, c) * fx;
		return top * (1 - fy) + bottom * fy;
	};
	const out = new PNG({ width: size, height: size });
	const scale = (2 * R) / size;
	for (let oy = 0; oy < size; oy++) {
		for (let ox = 0; ox < size; ox++) {
			let n = 0;
			const sum = [0, 0, 0];
			for (let sy = 0; sy < samples; sy++) {
				for (let sx = 0; sx < samples; sx++) {
					const dx = (ox + (sx + 0.5) / samples) * scale - R;
					const dy = (oy + (sy + 0.5) / samples) * scale - R;
					if (dx * dx + dy * dy > R * R) continue;
					n++;
					for (let c = 0; c < 3; c++) sum[c] += bilinear(cx + dx, cy + dy, c);
				}
			}
			const i = (oy * size + ox) * 4;
			const rgb = neutral(sum.map((v) => (n ? v / n : 0)));
			for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(rgb[c]);
			out.data[i + 3] = Math.round((255 * n) / samples ** 2);
		}
	}
	writeFileSync(join(outDir, `${rank}.png`), PNG.sync.write(out));
	console.log(`${rank}: rim centre (${cx}, ${cy}), ball radius ${R.toFixed(1)} px → src/data/rank-balls/${rank}.png`);
}
