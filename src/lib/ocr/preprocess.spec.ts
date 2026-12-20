import { describe, expect, it } from 'vitest';
import {
	computeOcrStrokeWidth,
	cropContentMargin,
	FORMULANET_SIZE,
	maybeInvertDarkBackground,
	normalizeGray,
	preprocessRgbaForFormulaNet,
	resizeAndPadGray,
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
});

describe('computeOcrStrokeWidth', () => {
	it('scales OCR stroke width proportionally to capture height', () => {
		expect(computeOcrStrokeWidth(100)).toBeCloseTo(3.5, 6);
		expect(computeOcrStrokeWidth(140)).toBeCloseTo(4.9, 6);
	});

	it('clamps very small and very tall capture heights to safe bounds', () => {
		expect(computeOcrStrokeWidth(20)).toBe(2);
		expect(computeOcrStrokeWidth(400)).toBe(6);
	});

	it('returns fallback width for invalid heights', () => {
		expect(computeOcrStrokeWidth(0)).toBe(3.5);
		expect(computeOcrStrokeWidth(Number.NaN, 4)).toBe(4);
	});
});
