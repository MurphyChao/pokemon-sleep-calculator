import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { matchRecipe } from "./cooking";
import { type DishReference, dishCandidates, maxPictureDistance, rankDishPictures } from "./dishPicture";
import { type RgbaImage, resize } from "./image";

const artDir = join(__dirname, "../data/dish-art");
const references: DishReference[] = readdirSync(artDir).map((f) => {
	const png = PNG.sync.read(readFileSync(join(artDir, f)));
	return { recipeId: f.replace(/\.png$/, ""), picture: { width: png.width, height: png.height, data: png.data } };
});
const picture = (id: string) => (references.find((r) => r.recipeId === id) as DishReference).picture;

/**
 * A result screen W wide: a pale cream background with the dish's picture drawn as the game does (a square
 * 0.55 W, centred, 0.36 W above the banner's top at `bannerTop`).
 */
function screen(dish: RgbaImage | undefined, W = 600, bannerTop = 1000): RgbaImage {
	const H = Math.round(W * 2.2);
	const data = new Uint8ClampedArray(W * H * 4);
	for (let i = 0; i < W * H; i++) data.set([255, 250, 235, 255], i * 4);
	if (dish) {
		const side = Math.round(0.55 * W);
		const art = resize(dish, side, side);
		const x0 = Math.round(W / 2 - side / 2);
		const y0 = Math.round(bannerTop - 0.36 * W - side / 2);
		for (let y = 0; y < side; y++) {
			for (let x = 0; x < side; x++) {
				const a = (y * side + x) * 4;
				const o = ((y0 + y) * W + x0 + x) * 4;
				const alpha = art.data[a + 3] / 255;
				for (let c = 0; c < 3; c++) data[o + c] = art.data[a + c] * alpha + data[o + c] * (1 - alpha);
			}
		}
	}
	return { width: W, height: H, data };
}

describe("rankDishPictures", () => {
	it("finds the dish drawn on the result screen, at the game's size and screen widths", () => {
		for (const [id, W] of [
			["flower_gift_macarons", 600],
			["bulldoze_guacamole_and_chips", 1206],
			["honey_gather_chocolate_waffles", 588],
		] as const) {
			const ranked = rankDishPictures(screen(picture(id), W, Math.round(W * 1.6)), Math.round(W * 1.6), references);
			expect(ranked[0].recipeId).toBe(id);
			expect(ranked[0].distance).toBeLessThan(0.03);
			expect(dishCandidates(ranked)).toEqual([id]);
		}
	});

	it("gives look-alike curries as candidates for the name to choose from", () => {
		const ranked = rankDishPictures(screen(picture("egg_bomb_curry")), 1000, references);
		const candidates = dishCandidates(ranked);
		expect(candidates[0]).toBe("egg_bomb_curry");
		expect(candidates).toContain("mild_honey_curry");
		expect(candidates.length).toBeLessThan(10);
		// The banner's name picks the right one even when read badly ("Mild Honey Curry", a letter wrong).
		expect(matchRecipe("Mild Honey Cury", candidates)).toBe("mild_honey_curry");
		expect(matchRecipe("回主畫面", candidates)).toBeUndefined();
	});

	it("gives no candidates when no dish is drawn", () => {
		const ranked = rankDishPictures(screen(undefined), 1000, references);
		expect(ranked[0].distance).toBeGreaterThan(maxPictureDistance);
		expect(dishCandidates(ranked)).toEqual([]);
		expect(dishCandidates([])).toEqual([]);
	});
});
