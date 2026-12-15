import { describe, expect, it } from 'vitest';
import {
	applyScreenshotStorageBudget,
	parsePersistedCanvasState,
	type PersistedCaptureGroup
} from './storage';

function makeCapture(id: string, blobSize?: number): PersistedCaptureGroup {
	return {
		id,
		rect: { x: 10, y: 20, width: 100, height: 60 },
		modelLabel: 'Mock OCR',
		latex: `x_{${id}}`,
		ocrNote: null,
		...(blobSize
			? { screenshotBlob: new Blob([new Uint8Array(blobSize)], { type: 'image/webp' }) }
			: {})
	};
}

describe('storage', () => {
	describe('applyScreenshotStorageBudget', () => {
		it('keeps newest screenshot blobs within budget and preserves metadata on evicted older captures', () => {
			const captures = [
				makeCapture('oldest', 600),
				makeCapture('middle', 500),
				makeCapture('handwriting'),
				makeCapture('newest', 400)
			];

			const budgeted = applyScreenshotStorageBudget(captures, 950);

			expect(budgeted).toHaveLength(4);
			expect(budgeted[3].screenshotBlob?.size).toBe(400);
			expect(budgeted[2].screenshotBlob).toBeUndefined();
			expect(budgeted[1].screenshotBlob?.size).toBe(500);
			// Oldest blob would push total to 1500 > 950, so its blob is evicted while LaTeX metadata stays
			expect(budgeted[0].screenshotBlob).toBeUndefined();
			expect(budgeted[0].latex).toBe('x_{oldest}');
			expect(budgeted[0].rect).toEqual({ x: 10, y: 20, width: 100, height: 60 });
		});

		it('drops all screenshot blobs when budget is zero', () => {
			const captures = [makeCapture('a', 128), makeCapture('b', 128)];
			const budgeted = applyScreenshotStorageBudget(captures, 0);

			expect(budgeted[0].screenshotBlob).toBeUndefined();
			expect(budgeted[1].screenshotBlob).toBeUndefined();
			expect(budgeted.map((c) => c.latex)).toEqual(['x_{a}', 'x_{b}']);
		});
	});

	describe('parsePersistedCanvasState', () => {
		it('accepts legacy v1 records without a captures field', () => {
			const parsed = parsePersistedCanvasState({
				strokes: [],
				camera: { x: 12, y: -4, zoom: 1.5 },
				updatedAt: 1700000000000
			});

			expect(parsed).toEqual({
				strokes: [],
				camera: { x: 12, y: -4, zoom: 1.5 },
				captures: [],
				updatedAt: 1700000000000
			});
		});

		it('filters malformed captures and rejects invalid camera payloads', () => {
			const blob = new Blob([new Uint8Array(16)], { type: 'image/webp' });
			const parsed = parsePersistedCanvasState({
				strokes: [],
				camera: { x: 0, y: 0, zoom: 1 },
				captures: [
					{
						id: 'valid',
						rect: { x: 0, y: 0, width: 50, height: 30 },
						modelLabel: 'Mock OCR',
						latex: 'a + b',
						ocrNote: 'note',
						screenshotBlob: blob
					},
					{
						id: 'broken-rect',
						rect: { x: NaN, y: 0, width: 50, height: 30 },
						modelLabel: 'Mock OCR',
						latex: 'x',
						ocrNote: null
					},
					'not-an-object'
				]
			});

			expect(parsed?.captures).toHaveLength(1);
			expect(parsed?.captures[0].id).toBe('valid');
			expect(parsed?.captures[0].screenshotBlob).toBe(blob);

			expect(
				parsePersistedCanvasState({
					strokes: [],
					camera: { x: 0, y: 0, zoom: 0 }
				})
			).toBeNull();
		});
	});
});
