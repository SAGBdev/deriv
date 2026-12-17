import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	applyImageStorageBudget,
	clearCanvasState,
	deleteCanvasDatabase,
	loadCanvasState,
	parsePersistedCanvasState,
	saveCanvasSlices,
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

	describe('split-slice IndexedDB persistence', () => {
		function installMockIndexedDb(options: { failFirstImageWrite?: boolean } = {}) {
			const data = new Map<string, unknown>();
			const putLog: string[][] = [];
			let openCalls = 0;
			let failNextImageWrite = options.failFirstImageWrite ?? false;

			const mockDb = {
				objectStoreNames: { contains: () => true },
				createObjectStore: vi.fn(),
				close: vi.fn(),
				onclose: null as (() => void) | null,
				onversionchange: null as (() => void) | null,
				transaction(_storeName: string, mode: string) {
					const writtenKeys: string[] = [];
					const pendingWrites: [string, unknown][] = [];
					let shouldFail = false;

					const tx = {
						oncomplete: null as (() => void) | null,
						onerror: null as (() => void) | null,
						onabort: null as (() => void) | null,
						objectStore() {
							return {
								get(key: string) {
									const req = {
										result: data.get(key),
										onsuccess: null as (() => void) | null,
										onerror: null as (() => void) | null
									};
									queueMicrotask(() => req.onsuccess?.());
									return req;
								},
								put(value: unknown, key: string) {
									writtenKeys.push(key);
									pendingWrites.push([key, value]);
									if (
										key === 'images' &&
										Array.isArray(value) &&
										value.length > 0 &&
										failNextImageWrite
									) {
										shouldFail = true;
										failNextImageWrite = false;
									}
								},
								delete(key: string) {
									data.delete(key);
								}
							};
						}
					};

					if (mode === 'readwrite') {
						queueMicrotask(() => {
							putLog.push(writtenKeys);
							if (shouldFail) {
								tx.onerror?.();
							} else {
								for (const [k, v] of pendingWrites) {
									data.set(k, v);
								}
								tx.oncomplete?.();
							}
						});
					}
					return tx;
				}
			};

			const mockIdb = {
				open: vi.fn(() => {
					openCalls++;
					const req = {
						result: mockDb,
						onupgradeneeded: null as (() => void) | null,
						onsuccess: null as (() => void) | null,
						onerror: null as (() => void) | null
					};
					queueMicrotask(() => req.onsuccess?.());
					return req;
				}),
				deleteDatabase: vi.fn(() => {
					data.clear();
					const req = {
						onsuccess: null as (() => void) | null,
						onerror: null as (() => void) | null,
						onblocked: null as (() => void) | null
					};
					queueMicrotask(() => req.onsuccess?.());
					return req;
				})
			};

			vi.stubGlobal('indexedDB', mockIdb);
			return {
				data,
				putLog,
				mockDb,
				getOpenCalls: () => openCalls
			};
		}

		afterEach(async () => {
			await deleteCanvasDatabase();
			vi.unstubAllGlobals();
		});

		it('reuses a single IndexedDB connection across repeated saves and writes only dirty slices', async () => {
			const mock = installMockIndexedDb();

			await saveCanvasSlices({
				strokes: [
					{
						id: 's1',
						color: '#171614',
						baseWidth: 4,
						bounds: { x: 0, y: 0, width: 10, height: 10 },
						points: [{ x: 0, y: 0, pressure: 0.5 }]
					}
				],
				camera: { x: 10, y: 20, zoom: 1.5 },
				images: [makeImage('img-1', 128)]
			});

			// Camera-only save should only write camera + meta and leave strokes & images untouched
			await saveCanvasSlices({
				camera: { x: 250, y: -40, zoom: 2 }
			});

			expect(mock.getOpenCalls()).toBe(1);
			expect(mock.putLog).toHaveLength(2);
			expect(mock.putLog[1]).toEqual(['camera', 'meta']);

			const loaded = await loadCanvasState();
			expect(mock.getOpenCalls()).toBe(1);
			expect(loaded?.camera).toEqual({ x: 250, y: -40, zoom: 2 });
			expect(loaded?.strokes).toHaveLength(1);
			expect(loaded?.images).toHaveLength(1);

			await clearCanvasState();
			expect(mock.data.size).toBe(0);
		});

		it('restores legacy monolithic default records with screenshotBlob and preserves slices on partial update', async () => {
			const mock = installMockIndexedDb();
			const legacyBlob = new Blob([new Uint8Array(32)], { type: 'image/webp' });
			mock.data.set('default', {
				strokes: [
					{
						id: 'legacy-s1',
						color: '#171614',
						baseWidth: 4,
						bounds: { x: 0, y: 0, width: 20, height: 20 },
						points: [{ x: 5, y: 5, pressure: 0.5 }]
					}
				],
				camera: { x: 5, y: 10, zoom: 1 },
				captures: [
					{
						id: 'c1',
						rect: { x: 0, y: 0, width: 80, height: 40 },
						modelLabel: 'Mock',
						latex: 'x = 2',
						ocrNote: null,
						screenshotBlob: legacyBlob
					}
				],
				links: [],
				images: [],
				updatedAt: 1700000000000
			});

			const restored = await loadCanvasState();
			expect(restored?.strokes).toHaveLength(1);
			expect(restored?.captures).toHaveLength(1);
			expect(restored?.images).toHaveLength(1);
			expect(restored?.images[0].blob).toBe(legacyBlob);

			// Panning after upgrade writes only camera+meta; reloading still preserves legacy strokes/captures/images
			await saveCanvasSlices({ camera: { x: 99, y: 88, zoom: 1.25 } });
			const afterPan = await loadCanvasState();
			expect(afterPan?.camera).toEqual({ x: 99, y: 88, zoom: 1.25 });
			expect(afterPan?.strokes).toHaveLength(1);
			expect(afterPan?.captures).toHaveLength(1);
			expect(afterPan?.images).toHaveLength(1);
		});

		it('retries without image blobs on quota failure while preserving non-image slices', async () => {
			const mock = installMockIndexedDb({ failFirstImageWrite: true });

			await saveCanvasSlices({
				camera: { x: 1, y: 2, zoom: 1 },
				strokes: [
					{
						id: 's-quota',
						color: '#171614',
						baseWidth: 4,
						bounds: { x: 0, y: 0, width: 10, height: 10 },
						points: [{ x: 1, y: 1, pressure: 0.5 }]
					}
				],
				images: [makeImage('huge', 512)]
			});

			expect(mock.putLog).toHaveLength(2);
			const loaded = await loadCanvasState();
			expect(loaded?.strokes).toHaveLength(1);
			expect(loaded?.strokes[0].id).toBe('s-quota');
			expect(loaded?.images).toEqual([]);
		});
	});
});
