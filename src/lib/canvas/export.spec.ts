import { describe, expect, it } from 'vitest';
import { computeOcrStrokeWidth } from './export';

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
