import { describe, expect, it } from 'vitest';
import {
	FORMULANET_SIZE,
	normalizeGray,
	preprocessRgbaForFormulaNet,
	preprocessRgbaForTexTeller,
	TEXTELLER_SIZE,
	UNIMERNET_MEAN,
	UNIMERNET_STD
} from './preprocess';

describe('FormulaNet image preprocessing', () => {
	it('crops white margins tightly around dark strokes and normalizes to 384x384 Float32Array', () => {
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
		// Single dark pixel cropped to 1x1 fills the entire 384x384 output with black
		expect(out[0]).toBeCloseTo(blackNormalized, 4);
		expect(out[out.length - 1]).toBeCloseTo(blackNormalized, 4);
	});

	it('inverts dark-background images to match equivalent light-background images', () => {
		const width = 20;
		const height = 10;
		const light = new Uint8ClampedArray(width * height * 4).fill(255);
		const dark = new Uint8ClampedArray(width * height * 4);
		for (let i = 0; i < dark.length; i += 4) {
			dark[i + 3] = 255;
		}
		for (let y = 3; y < 7; y++) {
			for (let x = 5; x < 15; x++) {
				const i = (y * width + x) * 4;
				light[i] = 0;
				light[i + 1] = 0;
				light[i + 2] = 0;
				dark[i] = 255;
				dark[i + 1] = 255;
				dark[i + 2] = 255;
			}
		}

		expect(preprocessRgbaForFormulaNet(dark, width, height)).toEqual(
			preprocessRgbaForFormulaNet(light, width, height)
		);
	});

	it('handles uniform images without NaN or crashing', () => {
		const uniform = new Uint8ClampedArray(12 * 8 * 4).fill(128);
		const out = preprocessRgbaForFormulaNet(uniform, 12, 8);
		expect(out.length).toBe(FORMULANET_SIZE * FORMULANET_SIZE);
		expect(out.every((v) => Number.isFinite(v))).toBe(true);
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
