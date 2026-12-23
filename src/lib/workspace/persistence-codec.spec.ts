import { describe, expect, it } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	hydratePersistedCapture,
	serializeCaptureRecord,
	serializeCaptures,
	serializeImageRecord,
	serializeImages,
	serializeLinkRecord,
	serializeLinks,
	serializeStrokeRecord
} from './persistence-codec.ts';
import type { PersistedCanvasImage, PersistedCaptureGroup } from './storage-schema.ts';
import type { CanvasImage } from './types.ts';

describe('persistence-codec', () => {
	it('hydrates persisted captures with reset ephemeral UI fields and cloned nested objects', () => {
		const persisted: PersistedCaptureGroup = {
			id: 'c1',
			rect: { x: 1, y: 2, width: 30, height: 40 },
			modelLabel: 'Texify',
			modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' },
			latex: 'x^2',
			ocrNote: 'note'
		};

		const hydrated = hydratePersistedCapture(persisted);

		expect(hydrated).toEqual({
			...persisted,
			comment: '',
			ocrError: null,
			ocrProgress: null,
			isRecognizing: false
		});
		expect(hydrated.rect).not.toBe(persisted.rect);
		expect(hydrated.modelOverride).not.toBe(persisted.modelOverride);
	});

	it('serializes capture and link records defensively without ephemeral fields', () => {
		const capture: PersistedCaptureGroup = {
			id: 'c1',
			rect: { x: 3, y: 4, width: 50, height: 20 },
			modelLabel: 'Mock',
			modelOverride: { providerId: 'ollama' },
			latex: 'a+b',
			comment: 'sum',
			ocrNote: null
		};
		const serializedCapture = serializeCaptureRecord(capture);
		expect(serializedCapture).toEqual(capture);
		expect(serializedCapture.rect).not.toBe(capture.rect);
		expect(serializedCapture.modelOverride).not.toBe(capture.modelOverride);
		expect(serializeCaptures([capture])).toEqual([capture]);

		const link = { id: 'l1', fromId: 'c1', toId: 'c2', label: 'next' };
		expect(serializeLinkRecord(link)).toEqual(link);
		expect(serializeLinkRecord(link)).not.toBe(link);
		expect(serializeLinks([link])).toEqual([link]);
	});

	it('serializes only canvas images with registered blobs', () => {
		const blob = new Blob([new Uint8Array(12)], { type: 'image/webp' });
		const rect = { x: 5, y: 6, width: 100, height: 80 };
		const images: CanvasImage[] = [
			{ id: 'transient', rect, canvas: {} as HTMLCanvasElement },
			{ id: 'persisted', rect, canvas: {} as HTMLCanvasElement }
		];
		const blobs = new Map<string, Blob>([['persisted', blob]]);

		const serialized = serializeImages(images, (id) => blobs.get(id));
		expect(serialized).toEqual([{ id: 'persisted', rect, blob }]);
		expect(serialized[0].rect).not.toBe(rect);
	});

	it('clones stroke and image records for IndexedDB writes', () => {
		const stroke: Stroke = {
			id: 's1',
			color: '#171614',
			baseWidth: 3,
			bounds: { x: 1, y: 2, width: 10, height: 20 },
			points: [{ x: 1, y: 2, pressure: 0.4 }]
		};
		const serializedStroke = serializeStrokeRecord(stroke);
		expect(serializedStroke).toEqual(stroke);
		expect(serializedStroke.bounds).not.toBe(stroke.bounds);
		expect(serializedStroke.points[0]).not.toBe(stroke.points[0]);

		const image: PersistedCanvasImage = {
			id: 'i1',
			rect: { x: 7, y: 8, width: 90, height: 60 },
			blob: new Blob([new Uint8Array(16)], { type: 'image/webp' })
		};
		const serializedImage = serializeImageRecord(image);
		expect(serializedImage).toEqual(image);
		expect(serializedImage.rect).not.toBe(image.rect);
	});
});
