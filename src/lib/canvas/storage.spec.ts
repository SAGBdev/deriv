import { describe, expect, it } from 'vitest';
import {
	applyImageStorageBudget,
	parsePersistedCanvasState,
	type PersistedCanvasImage
} from './storage';

function makeImage(id: string, blobSize: number): PersistedCanvasImage {
	return {
		id,
		rect: { x: 10, y: 20, width: 100, height: 60 },
		blob: new Blob([new Uint8Array(blobSize)], { type: 'image/webp' })
	};
}

describe('storage', () => {
	describe('applyImageStorageBudget', () => {
		it('keeps newest images within budget and drops older images that exceed budget', () => {
			const images = [makeImage('oldest', 600), makeImage('middle', 500), makeImage('newest', 400)];

			const budgeted = applyImageStorageBudget(images, 950);

			expect(budgeted).toHaveLength(2);
			expect(budgeted.map((img) => img.id)).toEqual(['middle', 'newest']);
			expect(budgeted[0].blob.size).toBe(500);
			expect(budgeted[1].blob.size).toBe(400);
		});

		it('drops all images when budget is zero', () => {
			const images = [makeImage('a', 128), makeImage('b', 128)];
			const budgeted = applyImageStorageBudget(images, 0);

			expect(budgeted).toHaveLength(0);
		});
	});

	describe('parsePersistedCanvasState', () => {
		it('accepts legacy v1 records without captures or images fields', () => {
			const parsed = parsePersistedCanvasState({
				strokes: [],
				camera: { x: 12, y: -4, zoom: 1.5 },
				updatedAt: 1700000000000
			});

			expect(parsed).toEqual({
				strokes: [],
				camera: { x: 12, y: -4, zoom: 1.5 },
				captures: [],
				links: [],
				images: [],
				updatedAt: 1700000000000
			});
		});

		it('parses images, migrates legacy capture screenshotBlob, and filters malformed entries', () => {
			const imageBlob = new Blob([new Uint8Array(24)], { type: 'image/webp' });
			const legacyBlob = new Blob([new Uint8Array(16)], { type: 'image/webp' });
			const parsed = parsePersistedCanvasState({
				strokes: [],
				camera: { x: 0, y: 0, zoom: 1 },
				images: [
					{
						id: 'img-1',
						rect: { x: 5, y: 10, width: 200, height: 100 },
						blob: imageBlob
					},
					{
						id: 'broken-img',
						rect: { x: 0, y: 0, width: 10, height: 10 },
						blob: 'not-a-blob'
					}
				],
				captures: [
					{
						id: 'valid',
						rect: { x: 0, y: 0, width: 50, height: 30 },
						modelLabel: 'Mock OCR',
						latex: 'a + b',
						ocrNote: 'note',
						screenshotBlob: legacyBlob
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
			expect(parsed?.images).toHaveLength(2);
			expect(parsed?.images[0].id).toBe('img-1');
			expect(parsed?.images[0].blob).toBe(imageBlob);
			expect(parsed?.images[1].id).toBe('valid:image');
			expect(parsed?.images[1].blob).toBe(legacyBlob);

			expect(
				parsePersistedCanvasState({
					strokes: [],
					camera: { x: 0, y: 0, zoom: 0 }
				})
			).toBeNull();
		});

		it('parses capture comments and filters dangling or self-loop links', () => {
			const parsed = parsePersistedCanvasState({
				strokes: [],
				camera: { x: 0, y: 0, zoom: 1 },
				captures: [
					{
						id: 'c1',
						rect: { x: 0, y: 0, width: 60, height: 30 },
						modelLabel: 'Mock',
						latex: 'x = 1',
						comment: 'given',
						ocrNote: null
					},
					{
						id: 'c2',
						rect: { x: 0, y: 80, width: 60, height: 30 },
						modelLabel: 'Mock',
						latex: 'x + 1 = 2',
						ocrNote: null
					}
				],
				links: [
					{ id: 'l1', fromId: 'c1', toId: 'c2', label: 'add 1' },
					{ id: 'self', fromId: 'c1', toId: 'c1', label: '' },
					{ id: 'dangling', fromId: 'c1', toId: 'missing', label: '' }
				]
			});

			expect(parsed?.captures[0].comment).toBe('given');
			expect(parsed?.captures[1].comment).toBe('');
			expect(parsed?.links).toEqual([{ id: 'l1', fromId: 'c1', toId: 'c2', label: 'add 1' }]);
		});

		it('parses capture modelOverride and defaults invalid or missing values to null', () => {
			const parsed = parsePersistedCanvasState({
				strokes: [],
				camera: { x: 0, y: 0, zoom: 1 },
				captures: [
					{
						id: 'c-onnx',
						rect: { x: 0, y: 0, width: 60, height: 30 },
						modelLabel: 'Texify',
						modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' },
						latex: 'x',
						ocrNote: null
					},
					{
						id: 'c-ollama',
						rect: { x: 0, y: 40, width: 60, height: 30 },
						modelLabel: 'Ollama',
						modelOverride: { providerId: 'ollama' },
						latex: 'y',
						ocrNote: null
					},
					{
						id: 'c-legacy',
						rect: { x: 0, y: 80, width: 60, height: 30 },
						modelLabel: 'Mock',
						latex: 'z',
						ocrNote: null
					},
					{
						id: 'c-bad',
						rect: { x: 0, y: 120, width: 60, height: 30 },
						modelLabel: 'Mock',
						modelOverride: { providerId: 'unknown' },
						latex: 'w',
						ocrNote: null
					}
				]
			});

			expect(parsed?.captures[0].modelOverride).toEqual({
				providerId: 'onnx-worker',
				onnxPresetId: 'texify'
			});
			expect(parsed?.captures[1].modelOverride).toEqual({ providerId: 'ollama' });
			expect(parsed?.captures[2].modelOverride).toBeNull();
			expect(parsed?.captures[3].modelOverride).toBeNull();
		});
	});
});
