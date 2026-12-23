import { describe, expect, it } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	isFiniteNumber,
	isValidStroke,
	orderByIds,
	parseImageSizes,
	parsePersistedCanvasState,
	parsePersistedImage
} from './storage-validation.ts';

function makeStroke(id: string, x = 0): Stroke {
	return {
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x, y: 0, width: 10, height: 10 },
		points: [{ x, y: 0, pressure: 0.5 }]
	};
}

describe('storage-validation', () => {
	describe('isFiniteNumber', () => {
		it('accepts finite numbers and rejects NaN, Infinity, and non-numbers', () => {
			expect(isFiniteNumber(0)).toBe(true);
			expect(isFiniteNumber(-42.5)).toBe(true);
			expect(isFiniteNumber(NaN)).toBe(false);
			expect(isFiniteNumber(Infinity)).toBe(false);
			expect(isFiniteNumber('1')).toBe(false);
			expect(isFiniteNumber(null)).toBe(false);
		});
	});

	describe('isValidStroke', () => {
		it('validates stroke structure and rejects malformed points or bounds', () => {
			expect(isValidStroke(makeStroke('s1'))).toBe(true);
			expect(isValidStroke(null)).toBe(false);
			expect(
				isValidStroke({
					...makeStroke('s2'),
					bounds: { x: NaN, y: 0, width: 10, height: 10 }
				})
			).toBe(false);
			expect(
				isValidStroke({
					...makeStroke('s3'),
					points: [{ x: 0, y: 0, pressure: Infinity }]
				})
			).toBe(false);
		});
	});

	describe('parsePersistedImage', () => {
		it('clones valid image rects and rejects non-Blob payloads', () => {
			const blob = new Blob([new Uint8Array(8)], { type: 'image/webp' });
			const rect = { x: 1, y: 2, width: 30, height: 40 };
			const parsed = parsePersistedImage({ id: 'img-1', rect, blob });

			expect(parsed).toEqual({ id: 'img-1', rect, blob });
			expect(parsed?.rect).not.toBe(rect);
			expect(parsePersistedImage({ id: 'img-2', rect, blob: 'nope' })).toBeNull();
		});
	});

	describe('orderByIds', () => {
		it('orders matching items by id list, skips unknown/non-string ids, and appends remaining items', () => {
			const items = [
				{ id: 'a', v: 1 },
				{ id: 'b', v: 2 },
				{ id: 'c', v: 3 }
			];
			const ordered = orderByIds(items, ['c', 'missing', 42, 'a']);

			expect(ordered.map((i) => i.id)).toEqual(['c', 'a', 'b']);
		});

		it('returns original order when order hint is not an array', () => {
			const items = [{ id: 'a' }, { id: 'b' }];
			expect(orderByIds(items, undefined).map((i) => i.id)).toEqual(['a', 'b']);
		});
	});

	describe('parseImageSizes', () => {
		it('keeps only non-negative finite numeric sizes', () => {
			expect(
				parseImageSizes({
					ok: 120,
					zero: 0,
					neg: -5,
					nan: NaN,
					inf: Infinity,
					str: '100'
				})
			).toEqual({ ok: 120, zero: 0 });
			expect(parseImageSizes(null)).toEqual({});
		});
	});

	describe('parsePersistedCanvasState', () => {
		it('rejects missing strokes array or non-positive camera zoom', () => {
			expect(parsePersistedCanvasState(null)).toBeNull();
			expect(parsePersistedCanvasState({ camera: { x: 0, y: 0, zoom: 1 } })).toBeNull();
			expect(
				parsePersistedCanvasState({ strokes: [], camera: { x: 0, y: 0, zoom: -1 } })
			).toBeNull();
		});
	});
});
