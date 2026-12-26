import { describe, expect, it } from 'vitest';
import {
	cropContentMargin,
	FORMULANET_SIZE,
	maybeInvertDarkBackground,
	normalizeGray,
	preprocessRgbaForFormulaNet,
	preprocessRgbaForTexTeller,
	resizeAndPadGray,
	rgbaToGray,
	TEXTELLER_SIZE,
	UNIMERNET_MEAN,
	UNIMERNET_STD
} from './preprocess';

describe('FormulaNet image preprocessing', () => {
	it('crops white margins tightly around dark strokes', () => {
		const width = 6;
		const height = 6;
		const data = new Uint8Array(width * height).fill(255);
		data[2 * width + 1] = 0;
		data[4 * width + 3] = 20;

		const cropped = cropContentMargin({ width, height, data });
		expect(cropped.width).toBe(3);
		expect(cropped.height).toBe(3);
		expect(cropped.data[0]).toBe(0);
		expect(cropped.data[cropped.data.length - 1]).toBe(20);
	});

	it('inverts dark-background images while keeping white-background images intact', () => {
		const darkBg = { width: 4, height: 1, data: new Uint8Array([10, 10, 10, 250]) };
		const inverted = maybeInvertDarkBackground(darkBg);
		expect(Array.from(inverted.data)).toEqual([245, 245, 245, 5]);

		const lightBg = { width: 4, height: 1, data: new Uint8Array([250, 250, 250, 10]) };
		const unchanged = maybeInvertDarkBackground(lightBg);
		expect(Array.from(unchanged.data)).toEqual([250, 250, 250, 10]);
	});

	it('resizes and pads into a 384x384 Float32Array normalized with UniMERNet stats', () => {
		const rgba = new Uint8ClampedArray(20 * 10 * 4).fill(255);
		// Draw a dark pixel in the center
		const idx = (5 * 20 + 10) * 4;
		rgba[idx] = 0;
		rgba[idx + 1] = 0;
		rgba[idx + 2] = 0;

		const out = preprocessRgbaForFormulaNet(rgba, 20, 10);
		expect(out).toBeInstanceOf(Float32Array);
		expect(out.length).toBe(FORMULANET_SIZE * FORMULANET_SIZE);

		const blackNormalized = (0 - UNIMERNET_MEAN) / UNIMERNET_STD;
		const whiteNormalized = (1 - UNIMERNET_MEAN) / UNIMERNET_STD;
		const normalized = normalizeGray({ width: 2, height: 1, data: new Uint8Array([0, 255]) });
		expect(normalized[0]).toBeCloseTo(blackNormalized, 4);
		expect(normalized[1]).toBeCloseTo(whiteNormalized, 4);

		const resized = resizeAndPadGray({ width: 2, height: 1, data: new Uint8Array([0, 255]) }, 4);
		expect(resized.width).toBe(4);
		expect(resized.height).toBe(4);
	});

	it('produces bit-exact output matching the standalone 5-stage pipeline across light, dark, uniform, and single-pixel inputs', () => {
		const runReference = (rgba: Uint8ClampedArray, width: number, height: number) => {
			let gray = rgbaToGray(rgba, width, height);
			gray = maybeInvertDarkBackground(gray);
			gray = cropContentMargin(gray);
			gray = resizeAndPadGray(gray, FORMULANET_SIZE);
			return normalizeGray(gray);
		};

		// 1. Light background with colored ink & anti-aliased edges
		const light = new Uint8ClampedArray(37 * 19 * 4).fill(255);
		for (let y = 4; y < 14; y++) {
			for (let x = 7; x < 28; x++) {
				const i = (y * 37 + x) * 4;
				light[i] = (x * 13) % 180;
				light[i + 1] = (y * 17) % 180;
				light[i + 2] = ((x + y) * 11) % 180;
			}
		}

		// 2. Dark background with bright stroke and half-integer interpolation sources
		const dark = new Uint8ClampedArray(33 * 21 * 4);
		for (let i = 0; i < dark.length; i += 4) {
			dark[i] = 18;
			dark[i + 1] = 20;
			dark[i + 2] = 22;
			dark[i + 3] = 255;
		}
		for (let y = 5; y < 15; y++) {
			for (let x = 8; x < 25; x++) {
				const i = (y * 33 + x) * 4;
				dark[i] = 220 + ((x + y) % 35);
				dark[i + 1] = 215 + (x % 30);
				dark[i + 2] = 200 + (y % 40);
			}
		}

		// 3. Uniform image (maxVal === minVal)
		const uniform = new Uint8ClampedArray(12 * 8 * 4).fill(128);

		// 4. Single-pixel stroke on light background
		const singlePx = new Uint8ClampedArray(16 * 12 * 4).fill(255);
		singlePx[(6 * 16 + 9) * 4] = 0;
		singlePx[(6 * 16 + 9) * 4 + 1] = 0;
		singlePx[(6 * 16 + 9) * 4 + 2] = 0;

		const cases: ReadonlyArray<readonly [string, Uint8ClampedArray, number, number]> = [
			['light', light, 37, 19],
			['dark', dark, 33, 21],
			['uniform', uniform, 12, 8],
			['single-pixel', singlePx, 16, 12]
		];

		for (const [label, rgba, w, h] of cases) {
			const actual = preprocessRgbaForFormulaNet(rgba, w, h);
			const expected = runReference(rgba, w, h);
			expect(actual, `${label} output exact match`).toEqual(expected);
		}
	});
});

describe('TexTeller image preprocessing', () => {
	it('crops margins, preserves aspect ratio, and white-pads to 448x448 grayscale', () => {
		// Wide 80x20 image with dark ink bar across the middle
		const width = 80;
		const height = 20;
		const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
		for (let y = 8; y < 12; y++) {
			for (let x = 10; x < 70; x++) {
				const i = (y * width + x) * 4;
				rgba[i] = 0;
				rgba[i + 1] = 0;
				rgba[i + 2] = 0;
			}
		}

		const out = preprocessRgbaForTexTeller(rgba, width, height);
		expect(out.width).toBe(TEXTELLER_SIZE);
		expect(out.height).toBe(TEXTELLER_SIZE);
		expect(out.data.length).toBe(TEXTELLER_SIZE * TEXTELLER_SIZE);
		// Top-left corner padding must be white (255), not black (0)
		expect(out.data[0]).toBe(255);
		// Bottom-right corner padding must be white (255)
		expect(out.data[out.data.length - 1]).toBe(255);
		// Center pixel should be dark ink
		expect(
			out.data[Math.floor(TEXTELLER_SIZE / 2) * TEXTELLER_SIZE + Math.floor(TEXTELLER_SIZE / 2)]
		).toBeLessThan(30);
	});
});
