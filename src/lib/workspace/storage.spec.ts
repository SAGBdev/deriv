import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	applyImageStorageBudget,
	clearCanvasState,
	deleteCanvasDatabase,
	loadCanvasState,
	MAX_PERSISTED_SCREENSHOT_BYTES,
	parsePersistedCanvasState,
	saveCanvasSlices,
	type PersistedCanvasImage
} from './storage';
import type { Stroke } from '#lib/canvas/types.ts';

function makeImage(id: string, blobSize: number): PersistedCanvasImage {
	return {
		id,
		rect: { x: 10, y: 20, width: 100, height: 60 },
		blob: new Blob([new Uint8Array(blobSize)], { type: 'image/webp' })
	};
}

function makeStroke(id: string, x = 0): Stroke {
	return {
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x, y: 0, width: 10, height: 10 },
		points: [{ x, y: 0, pressure: 0.5 }]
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

	describe('v2 per-entity IndexedDB persistence', () => {
		interface TxLogEntry {
			puts: Array<{ store: string; key: string }>;
			deletes: Array<{ store: string; key: string }>;
			clears: string[];
		}

		function installMockIndexedDb(options: { failFirstImageWrite?: boolean } = {}) {
			const stores = new Map<string, Map<string, unknown>>([
				['scratchpad', new Map()],
				['strokes', new Map()],
				['images', new Map()]
			]);
			const txLog: TxLogEntry[] = [];
			const readKeyLog: Array<{ store: string; key: string }> = [];
			let openCalls = 0;
			let failNextImageWrite = options.failFirstImageWrite ?? false;

			const mockDb = {
				objectStoreNames: {
					contains: (name: string) => stores.has(name)
				},
				createObjectStore: vi.fn((name: string) => {
					if (!stores.has(name)) stores.set(name, new Map());
				}),
				close: vi.fn(),
				onclose: null as (() => void) | null,
				onversionchange: null as (() => void) | null,
				transaction(_storeNames: string | string[], mode: string) {
					const entry: TxLogEntry = { puts: [], deletes: [], clears: [] };
					const ops: Array<() => void> = [];
					let shouldFail = false;

					const tx = {
						oncomplete: null as (() => void) | null,
						onerror: null as (() => void) | null,
						onabort: null as (() => void) | null,
						objectStore(storeName: string) {
							const map = stores.get(storeName);
							if (!map) throw new Error(`Unknown store: ${storeName}`);
							return {
								get(key: string) {
									readKeyLog.push({ store: storeName, key });
									const req = {
										result: map.get(key),
										onsuccess: null as (() => void) | null,
										onerror: null as (() => void) | null
									};
									queueMicrotask(() => req.onsuccess?.());
									return req;
								},
								getAll() {
									const req = {
										result: [...map.values()],
										onsuccess: null as (() => void) | null,
										onerror: null as (() => void) | null
									};
									queueMicrotask(() => req.onsuccess?.());
									return req;
								},
								put(value: unknown, key?: string) {
									const resolvedKey =
										key !== undefined
											? key
											: typeof value === 'object' && value !== null && 'id' in value
												? String(value.id)
												: '';
									entry.puts.push({ store: storeName, key: resolvedKey });
									ops.push(() => map.set(resolvedKey, value));
									if (storeName === 'images' && failNextImageWrite) {
										shouldFail = true;
										failNextImageWrite = false;
									}
								},
								delete(key: string) {
									entry.deletes.push({ store: storeName, key });
									ops.push(() => map.delete(key));
								},
								clear() {
									entry.clears.push(storeName);
									ops.push(() => map.clear());
								}
							};
						}
					};

					if (mode === 'readwrite') {
						queueMicrotask(() => {
							txLog.push(entry);
							if (shouldFail) {
								tx.onerror?.();
							} else {
								for (const op of ops) op();
								tx.oncomplete?.();
							}
						});
					}
					return tx;
				}
			};

			const mockIdb = {
				open: vi.fn((_name: string, version?: number) => {
					openCalls++;
					const req = {
						result: mockDb,
						onupgradeneeded: null as (() => void) | null,
						onsuccess: null as (() => void) | null,
						onerror: null as (() => void) | null
					};
					queueMicrotask(() => {
						if (version === 2) {
							req.onupgradeneeded?.();
						}
						req.onsuccess?.();
					});
					return req;
				}),
				deleteDatabase: vi.fn(() => {
					for (const map of stores.values()) map.clear();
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
				stores,
				data: stores.get('scratchpad')!,
				strokesStore: stores.get('strokes')!,
				imagesStore: stores.get('images')!,
				txLog,
				readKeyLog,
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
				strokes: [makeStroke('s1')],
				camera: { x: 10, y: 20, zoom: 1.5 },
				images: [makeImage('img-1', 128)]
			});

			// Camera-only save should only write camera + meta and leave strokes & images untouched
			await saveCanvasSlices({
				camera: { x: 250, y: -40, zoom: 2 }
			});

			expect(mock.getOpenCalls()).toBe(1);
			expect(mock.txLog).toHaveLength(2);
			expect(mock.txLog[1].puts).toEqual([
				{ store: 'scratchpad', key: 'camera' },
				{ store: 'scratchpad', key: 'meta' }
			]);

			const loaded = await loadCanvasState();
			expect(mock.getOpenCalls()).toBe(1);
			expect(loaded?.camera).toEqual({ x: 250, y: -40, zoom: 2 });
			expect(loaded?.strokes).toHaveLength(1);
			expect(loaded?.images).toHaveLength(1);

			await clearCanvasState();
			expect(mock.data.size).toBe(0);
			expect(mock.strokesStore.size).toBe(0);
			expect(mock.imagesStore.size).toBe(0);
		});

		it('performs incremental dirty writes and deletes in per-entity stores while preserving order', async () => {
			const mock = installMockIndexedDb();

			await saveCanvasSlices({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [makeStroke('s1', 0), makeStroke('s2', 20), makeStroke('s3', 40)],
				images: [makeImage('img-1', 100), makeImage('img-2', 200)]
			});

			// Append s4, modify s2, and delete s1 without rewriting s3
			const updatedS2 = makeStroke('s2', 99);
			const addedS4 = makeStroke('s4', 150);
			await saveCanvasSlices({
				strokeDelta: {
					put: [updatedS2, addedS4],
					deleteIds: ['s1'],
					order: ['s2', 's3', 's4']
				}
			});

			const strokeTx = mock.txLog[mock.txLog.length - 1];
			expect(strokeTx.clears).toEqual([]);
			expect(strokeTx.puts.filter((p) => p.store === 'strokes').map((p) => p.key)).toEqual([
				's2',
				's4'
			]);
			expect(strokeTx.deletes).toEqual([{ store: 'strokes', key: 's1' }]);

			// Delete img-1 and add img-3 without rewriting img-2
			const addedImg3 = makeImage('img-3', 300);
			await saveCanvasSlices({
				imageDelta: {
					put: [addedImg3],
					deleteIds: ['img-1'],
					order: ['img-2', 'img-3'],
					sizesById: { 'img-2': 200, 'img-3': 300 }
				}
			});

			const imgTx = mock.txLog[mock.txLog.length - 1];
			expect(imgTx.clears).toEqual([]);
			expect(imgTx.puts.filter((p) => p.store === 'images').map((p) => p.key)).toEqual(['img-3']);
			expect(imgTx.deletes).toEqual([{ store: 'images', key: 'img-1' }]);

			const loaded = await loadCanvasState();
			expect(loaded?.strokes.map((s) => s.id)).toEqual(['s2', 's3', 's4']);
			expect(loaded?.strokes[0].bounds.x).toBe(99);
			expect(loaded?.images.map((img) => img.id)).toEqual(['img-2', 'img-3']);
		});

		it('enforces the 10 MB image byte cap during incremental delta writes by evicting oldest images', async () => {
			const mock = installMockIndexedDb();
			const fourMb = 4 * 1024 * 1024;
			const fiveMb = 5 * 1024 * 1024;

			await saveCanvasSlices({
				camera: { x: 0, y: 0, zoom: 1 },
				images: [makeImage('img-old', fourMb), makeImage('img-mid', fourMb)]
			});

			// Adding a 5 MB image exceeds MAX_PERSISTED_SCREENSHOT_BYTES (10 MB): img-old must be evicted
			expect(fourMb + fourMb + fiveMb).toBeGreaterThan(MAX_PERSISTED_SCREENSHOT_BYTES);
			await saveCanvasSlices({
				imageDelta: {
					put: [makeImage('img-new', fiveMb)],
					deleteIds: [],
					order: ['img-old', 'img-mid', 'img-new'],
					sizesById: { 'img-old': fourMb, 'img-mid': fourMb, 'img-new': fiveMb }
				}
			});

			expect(mock.imagesStore.has('img-old')).toBe(false);
			expect(mock.imagesStore.has('img-mid')).toBe(true);
			expect(mock.imagesStore.has('img-new')).toBe(true);

			const loaded = await loadCanvasState();
			expect(loaded?.images.map((img) => img.id)).toEqual(['img-mid', 'img-new']);
		});

		it('migrates legacy default records and v1 slice keys once, deletes them, and skips default on future loads', async () => {
			const mock = installMockIndexedDb();
			const legacyBlob = new Blob([new Uint8Array(32)], { type: 'image/webp' });
			mock.data.set('default', {
				strokes: [makeStroke('legacy-s1', 5)],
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
			expect(restored?.strokes[0].id).toBe('legacy-s1');
			expect(restored?.captures).toHaveLength(1);
			expect(restored?.images).toHaveLength(1);
			expect(restored?.images[0].blob).toBe(legacyBlob);

			// Legacy default key and v1 array keys were deleted and migrated into per-entity stores
			expect(mock.data.has('default')).toBe(false);
			expect(mock.data.has('strokes')).toBe(false);
			expect(mock.data.has('images')).toBe(false);
			expect(mock.strokesStore.has('legacy-s1')).toBe(true);
			expect(mock.imagesStore.has('c1:image')).toBe(true);

			// Panning after migration writes only camera+meta; reloading skips reading 'default'
			mock.readKeyLog.length = 0;
			await saveCanvasSlices({ camera: { x: 99, y: 88, zoom: 1.25 } });
			const afterPan = await loadCanvasState();
			expect(afterPan?.camera).toEqual({ x: 99, y: 88, zoom: 1.25 });
			expect(afterPan?.strokes).toHaveLength(1);
			expect(afterPan?.captures).toHaveLength(1);
			expect(afterPan?.images).toHaveLength(1);
			expect(mock.readKeyLog.some((r) => r.key === 'default')).toBe(false);
		});

		it('migrates v1 split-slice strokes and images keys into v2 per-entity stores and deletes v1 keys', async () => {
			const mock = installMockIndexedDb();
			mock.data.set('camera', { x: 1, y: 2, zoom: 1.5 });
			mock.data.set('strokes', [makeStroke('v1-s1', 10), makeStroke('v1-s2', 30)]);
			mock.data.set('images', [makeImage('v1-img1', 64)]);
			mock.data.set('meta', { updatedAt: 1700000001000 });

			const loaded = await loadCanvasState();
			expect(loaded?.strokes.map((s) => s.id)).toEqual(['v1-s1', 'v1-s2']);
			expect(loaded?.images.map((i) => i.id)).toEqual(['v1-img1']);
			expect(mock.data.has('strokes')).toBe(false);
			expect(mock.data.has('images')).toBe(false);
			expect(mock.strokesStore.size).toBe(2);
			expect(mock.imagesStore.size).toBe(1);
		});

		it('retries without image blobs on quota failure while preserving non-image slices', async () => {
			const mock = installMockIndexedDb({ failFirstImageWrite: true });

			await saveCanvasSlices({
				camera: { x: 1, y: 2, zoom: 1 },
				strokes: [makeStroke('s-quota', 1)],
				images: [makeImage('huge', 512)]
			});

			expect(mock.txLog).toHaveLength(2);
			const loaded = await loadCanvasState();
			expect(loaded?.strokes).toHaveLength(1);
			expect(loaded?.strokes[0].id).toBe('s-quota');
			expect(loaded?.images).toEqual([]);
		});

		it('reads persisted imageSizes when imageDelta omits sizesById', async () => {
			const mock = installMockIndexedDb();
			const fourMb = 4 * 1024 * 1024;
			const fiveMb = 5 * 1024 * 1024;

			await saveCanvasSlices({
				camera: { x: 0, y: 0, zoom: 1 },
				images: [makeImage('img-old', fourMb), makeImage('img-mid', fourMb)]
			});

			mock.readKeyLog.length = 0;
			await saveCanvasSlices({
				imageDelta: {
					put: [makeImage('img-new', fiveMb)],
					deleteIds: [],
					order: ['img-old', 'img-mid', 'img-new']
				}
			});

			expect(mock.readKeyLog.some((r) => r.key === 'imageSizes')).toBe(true);
			expect(mock.imagesStore.has('img-old')).toBe(false);
			expect(mock.imagesStore.has('img-mid')).toBe(true);
			expect(mock.imagesStore.has('img-new')).toBe(true);
		});

		it('resets migration tracking in deleteCanvasDatabase so recreated databases migrate again', async () => {
			const mock = installMockIndexedDb();

			await saveCanvasSlices({ camera: { x: 0, y: 0, zoom: 1 } });
			await deleteCanvasDatabase();

			mock.data.set('default', {
				strokes: [makeStroke('after-delete', 3)],
				camera: { x: 3, y: 4, zoom: 1 },
				captures: [],
				links: [],
				images: [],
				updatedAt: 1700000002000
			});

			const restored = await loadCanvasState();
			expect(restored?.strokes.map((s) => s.id)).toEqual(['after-delete']);
			expect(mock.data.has('default')).toBe(false);
			expect(mock.strokesStore.has('after-delete')).toBe(true);
		});
	});
});
