/**
 * Recognizes the dish on the cooking result screen by its picture: the game draws the dish's artwork (the
 * same pictures as src/data/dish-art) as a square about 0.55 of the screen width, centred, about 0.35–0.39
 * widths above the dish name banner (it settles into place as the screen opens). The square is cut out at a
 * few sizes and heights, shrunk to the reference size, and compared with each reference where the reference
 * is opaque (its transparent corners show the screen's background).
 *
 * Measured on 34 result screenshots (720 to 1206 px wide) of 18 dishes: the right picture is 0.03–0.09
 * from the screenshot and every other dish at least 0.08 farther (0.10 or more but for two look-alike salads). Some dishes look alike, though: the curries share a
 * plate and a sauce, and their pictures are as little as 0.056 apart. Then the name decides (see cooking.ts).
 */
import { crop, type RgbaImage, resize } from "./image";

/** A dish's artwork: a square picture with a transparent background (src/data/dish-art). */
export interface DishReference {
	recipeId: string;
	picture: RgbaImage;
}

export interface DishPictureMatch {
	recipeId: string;
	/** Average colour difference (0–1) over the reference's opaque pixels, at the best placement tried. */
	distance: number;
}

/** Sides of the square tried, in screen widths (0.58 on a 720 px wide screen, 0.53 on a 1170 px one). */
const sides = [0.53, 0.54, 0.55, 0.56, 0.57, 0.58];
/**
 * Shifts of the square's centre from the screen's middle tried, in screen widths: some reference pictures
 * aren't quite centred (Jigglypuff's Fruity Flan and Big Malasada sit 0.01 to the left).
 */
const shifts = [-0.01, 0, 0.01];
/** Heights of the square's centre above the banner's top tried, in screen widths. */
const offsets = Array.from({ length: 18 }, (_, i) => 0.32 + i * 0.005);
/** Reference pixels at least this opaque are compared. */
const minAlpha = 230;

/** The dish's square cut at each size and height tried that fits in the screenshot, shrunk to `size` × `size`. */
function candidateSquares(img: RgbaImage, bannerTop: number, size: number): RgbaImage[] {
	const W = img.width;
	const out: RgbaImage[] = [];
	for (const side of sides) {
		const s = Math.round(side * W);
		for (const shift of shifts) {
			const x = Math.round(W / 2 + shift * W - s / 2);
			for (const offset of offsets) {
				const y = Math.round(bannerTop - offset * W - s / 2);
				if (x < 0 || y < 0 || x + s > W || y + s > img.height) continue;
				out.push(resize(crop(img, { x, y, width: s, height: s }), size, size));
			}
		}
	}
	return out;
}

/** How different a reference is from a cut-out square of the same size: average colour difference over its opaque pixels. */
function pictureDistance(reference: RgbaImage, square: RgbaImage): number {
	const a = reference.data;
	const b = square.data;
	let sum = 0;
	let n = 0;
	for (let i = 0; i < a.length; i += 4) {
		if (a[i + 3] < minAlpha) continue;
		sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
		n++;
	}
	return n ? sum / (n * 3 * 255) : Number.POSITIVE_INFINITY;
}

/** Every reference's distance from the dish on a result screenshot whose banner starts at `bannerTop`, closest first. */
export function rankDishPictures(img: RgbaImage, bannerTop: number, references: DishReference[]): DishPictureMatch[] {
	const squares = new Map<string, RgbaImage[]>();
	const ranked: DishPictureMatch[] = [];
	for (const { recipeId, picture } of references) {
		if (picture.width !== picture.height) continue;
		const key = String(picture.width);
		let cut = squares.get(key);
		if (!cut) {
			cut = candidateSquares(img, bannerTop, picture.width);
			squares.set(key, cut);
		}
		let distance = Number.POSITIVE_INFINITY;
		for (const square of cut) distance = Math.min(distance, pictureDistance(picture, square));
		if (Number.isFinite(distance)) ranked.push({ recipeId, distance });
	}
	return ranked.sort((a, b) => a.distance - b.distance);
}

/** The picture is the dish's only if it is at least this close (right pictures measure 0.03–0.09)… */
export const maxPictureDistance = 0.12;
/**
 * …and every other dish is at least this much farther. Dishes within it are look-alikes (curries are
 * 0.056–0.08 apart): the name picks one of them.
 */
export const pictureMargin = 0.08;

/**
 * What the picture says: the dishes it could be (one when it's clear, a few look-alikes, or none when no
 * picture is close enough).
 */
export function dishCandidates(ranked: DishPictureMatch[]): string[] {
	const best = ranked[0];
	if (!best || best.distance > maxPictureDistance) return [];
	return ranked.filter((m) => m.distance - best.distance < pictureMargin).map((m) => m.recipeId);
}
