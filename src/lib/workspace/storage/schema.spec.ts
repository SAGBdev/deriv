import { describe, expect, it } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	cloneCapture,
	cloneRect,
	parseImageSizes,
	parseLegacySnapshot,
	parseMeta,
	parseStrokesArray,
	parseStrokesRecord,
	SCHEMA_VERSION
} from './schema.ts';

function makeStroke(id = 's1'): Stroke {
	return {
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x: 0, y: 0, width: 10, height: 10 },
		points: [{ x: 0, y: 0, pressure: 0.5 }]
	};
}

describe('storage/schema', () => {
	it('clones rects and captures without aliasing nested objects', () => {
		const rect = { x: 1, y: 2, width: 3, height: 4 };
		const rectCopy = cloneRect(rect);
		expect(rectCopy).toEqual(rect);
		expect(rectCopy).not.toBe(rect);

		const capture = {
			id: 'c1',
			rect,
			modelLabel: 'Mock',
			modelOverride: { providerId: 'onnx-worker' as const, onnxPresetId: 'texify' as const },
			latex: 'x',
			ocrNote: 'note'
		};
		const captureCopy = cloneCapture(capture);
		expect(captureCopy).toEqual(capture);
		expect(captureCopy.rect).not.toBe(capture.rect);
		expect(captureCopy.modelOverride).not.toBe(capture.modelOverride);
	});

	it('validates strokes arrays and split strokes records', () => {
		const stroke = makeStroke();
		expect(parseStrokesArray([stroke])).toEqual([stroke]);
		expect(parseStrokesArray('nope')).toBeNull();
		expect(parseStrokesArray([{ id: 'bad' }])).toBeNull();
		expect(
			parseStrokesArray([{ ...stroke, points: [{ x: 0, y: 0, pressure: Number.NaN }] }])
		).toBeNull();

		expect(parseStrokesRecord(undefined)).toEqual([]);
		expect(parseStrokesRecord({ schemaVersion: SCHEMA_VERSION, strokes: [stroke] })).toEqual([
			stroke
		]);
		expect(parseStrokesRecord({ schemaVersion: 99, strokes: [] })).toBeNull();
	});

	it('validates workspace meta, legacy snapshots, and imageSizes maps', () => {
		const metaInput = {
			schemaVersion: SCHEMA_VERSION,
			camera: { x: 1, y: 2, zoom: 1.5 },
			captures: [
				{
					id: 'c1',
					rect: { x: 0, y: 0, width: 50, height: 25 },
					modelLabel: 'Mock',
					modelOverride: null,
					latex: 'a+b',
					ocrNote: 123
				}
			],
			imageRefs: [{ id: 'img-1', rect: { x: 5, y: 6, width: 70, height: 80 } }],
			updatedAt: 42
		};
		const parsedMeta = parseMeta(metaInput);
		expect(parsedMeta).toEqual({
			...metaInput,
			captures: [{ ...metaInput.captures[0], ocrNote: null }]
		});
		expect(parseMeta({ ...metaInput, camera: { x: 0, y: 0, zoom: 0 } })).toBeNull();

		const stroke = makeStroke('legacy');
		expect(parseLegacySnapshot({ ...metaInput, strokes: [stroke] })).toEqual({
			...parsedMeta,
			strokes: [stroke]
		});
		expect(parseLegacySnapshot({ ...metaInput, strokes: 'bad' })).toBeNull();

		expect(parseImageSizes({ a: 0, b: 1024 })).toEqual({ a: 0, b: 1024 });
		expect(parseImageSizes([])).toBeNull();
		expect(parseImageSizes({ a: -1 })).toBeNull();
		expect(parseImageSizes({ a: '10' })).toBeNull();
	});
});
