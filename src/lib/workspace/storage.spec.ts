import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	clearCanvasState,
	deleteCanvasDatabase,
	deleteCanvasImages,
	loadCanvasState,
	MAX_PERSISTED_SCREENSHOT_BYTES,
	saveCanvasImages,
	saveCanvasState,
	type PersistedCaptureGroup
} from './storage.ts';

function makeStroke(id: string, x = 0): Stroke {
	return {
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x, y: 0, width: 10, height: 10 },
		points: [{ x, y: 0, pressure: 0.5 }]
	};
}

function makeCapture(
	id: string,
	overrides?: Partial<PersistedCaptureGroup>
): PersistedCaptureGroup {
	return {
		id,
		rect: { x: 10, y: 20, width: 120, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: 'x^2',
		ocrNote: null,
		...overrides
	};
}

function makeBlob(size: number, type = 'image/webp'): Blob {
	return new Blob([new Uint8Array(size)], { type });
}

interface TxLogEntry {
	storeNames: string[];
	puts: Array<{ store: string; key: string }>;
	deletes: Array<{ store: string; key: string }>;
	clears: string[];
}

function installMockIndexedDb(options?: { missingStores?: boolean }) {
	const stores = new Map<string, Map<string, unknown>>([
		['state', new Map()],
		['images', new Map()]
	]);
	const txLog: TxLogEntry[] = [];
	const deletedDbs: string[] = [];
	const stats = { getAllCalls: 0, getAllKeysCalls: 0 };
	let abortReadWrite = false;

	const mockDb = {
		objectStoreNames: {
			contains: (name: string) => (options?.missingStores ? false : stores.has(name))
		},
		createObjectStore: vi.fn((name: string) => {
			if (!stores.has(name)) stores.set(name, new Map());
		}),
		close: vi.fn(),
		onclose: null as (() => void) | null,
		onversionchange: null as (() => void) | null,
		transaction(storeNames: string | string[], mode: string) {
			const names = Array.isArray(storeNames) ? storeNames : [storeNames];
			const entry: TxLogEntry = { storeNames: names, puts: [], deletes: [], clears: [] };
			const ops: Array<() => void> = [];
			let aborted = false;
			let pendingReads = 0;
			let finished = false;

			const maybeComplete = () => {
				if (finished || mode !== 'readwrite' || pendingReads > 0) return;
				finished = true;
				if (aborted || abortReadWrite) {
					tx.onabort?.();
					return;
				}
				txLog.push(entry);
				for (const op of ops) op();
				tx.oncomplete?.();
			};

			const tx = {
				oncomplete: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onabort: null as (() => void) | null,
				abort() {
					aborted = true;
					maybeComplete();
				},
				objectStore(storeName: string) {
					const map = stores.get(storeName);
					if (!map) throw new Error(`Unknown store: ${storeName}`);
					return {
						get(key: string) {
							pendingReads += 1;
							const req = {
								result: map.get(key),
								error: null,
								onsuccess: null as (() => void) | null,
								onerror: null as (() => void) | null
							};
							queueMicrotask(() => {
								pendingReads -= 1;
								req.onsuccess?.();
								maybeComplete();
							});
							return req;
						},
						getAll() {
							stats.getAllCalls += 1;
							pendingReads += 1;
							const req = {
								result: [...map.values()],
								error: null,
								onsuccess: null as (() => void) | null,
								onerror: null as (() => void) | null
							};
							queueMicrotask(() => {
								pendingReads -= 1;
								req.onsuccess?.();
								maybeComplete();
							});
							return req;
						},
						getAllKeys() {
							stats.getAllKeysCalls += 1;
							pendingReads += 1;
							const req = {
								result: [...map.keys()],
								error: null,
								onsuccess: null as (() => void) | null,
								onerror: null as (() => void) | null
							};
							queueMicrotask(() => {
								pendingReads -= 1;
								req.onsuccess?.();
								maybeComplete();
							});
							return req;
						},
						put(value: unknown, key?: string) {
							const resolvedKey = key ?? '';
							entry.puts.push({ store: storeName, key: resolvedKey });
							ops.push(() => map.set(resolvedKey, value));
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
				queueMicrotask(() => maybeComplete());
			}

			return tx;
		}
	};

	const mockIdb = {
		open: vi.fn((name: string, version?: number) => {
			void name;
			void version;
			const req = {
				result: mockDb,
				onupgradeneeded: null as (() => void) | null,
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null
			};
			queueMicrotask(() => {
				req.onupgradeneeded?.();
				req.onsuccess?.();
			});
			return req;
		}),
		deleteDatabase: vi.fn((name: string) => {
			deletedDbs.push(name);
			stores.get('state')?.clear();
			stores.get('images')?.clear();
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
		txLog,
		stats,
		deletedDbs,
		mockIdb,
		mockDb,
		setAbortReadWrite: (v: boolean) => {
			abortReadWrite = v;
		}
	};
}

describe('storage', () => {
	afterEach(async () => {
		await deleteCanvasDatabase();
		vi.unstubAllGlobals();
	});

	it('round-trips camera, strokes, captures, links, and images across state and images stores', async () => {
		const { mockIdb, stores } = installMockIndexedDb();
		const blob = makeBlob(64);
		const stroke = makeStroke('s1', 25);
		const capture = makeCapture('c1', {
			modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' }
		});

		expect(await saveCanvasImages([{ id: 'img-1', blob }])).toEqual(['img-1']);
		await saveCanvasState({
			camera: { x: 10, y: -5, zoom: 1.5 },
			strokes: [stroke],
			captures: [capture],
			imageRefs: [{ id: 'img-1', rect: { x: 5, y: 15, width: 200, height: 100 } }]
		});

		expect(mockIdb.open).toHaveBeenCalledWith('deriv-scratchpad', 1);
		expect(stores.get('state')?.has('meta')).toBe(true);
		expect(stores.get('state')?.has('strokes')).toBe(true);
		expect(stores.get('state')?.has('current')).toBe(false);
		expect(stores.get('images')?.get('img-1')).toBe(blob);

		const loaded = await loadCanvasState();
		expect(loaded).not.toBeNull();
		expect(loaded?.camera).toEqual({ x: 10, y: -5, zoom: 1.5 });
		expect(loaded?.strokes).toEqual([stroke]);
		expect(loaded?.captures).toEqual([capture]);
		expect(loaded?.images).toEqual([
			{ id: 'img-1', rect: { x: 5, y: 15, width: 200, height: 100 }, blob }
		]);
		expect(typeof loaded?.updatedAt).toBe('number');
	});

	it('skips missing or empty image blobs when joining imageRefs', async () => {
		const { stores } = installMockIndexedDb();
		const validBlob = makeBlob(32);
		stores.get('images')?.set('img-ok', validBlob);
		stores.get('images')?.set('img-empty', makeBlob(0));

		await saveCanvasState({
			camera: { x: 0, y: 0, zoom: 1 },
			strokes: [],
			captures: [],
			imageRefs: [
				{ id: 'img-ok', rect: { x: 0, y: 0, width: 10, height: 10 } },
				{ id: 'img-missing', rect: { x: 20, y: 0, width: 10, height: 10 } },
				{ id: 'img-empty', rect: { x: 40, y: 0, width: 10, height: 10 } }
			]
		});

		const loaded = await loadCanvasState();
		expect(loaded?.images).toEqual([
			{ id: 'img-ok', rect: { x: 0, y: 0, width: 10, height: 10 }, blob: validBlob }
		]);
	});

	it('writes meta and strokes atomically on full save and only meta when strokesDirty is false', async () => {
		const { txLog, stores } = installMockIndexedDb();
		const blob = makeBlob(128);
		await saveCanvasImages([{ id: 'img-1', blob }]);
		stores.get('state')?.set('current', { legacy: true });
		txLog.length = 0;

		await saveCanvasState(
			{
				camera: { x: 50, y: 60, zoom: 2 },
				strokes: [makeStroke('s1')],
				captures: [],
				imageRefs: [{ id: 'img-1', rect: { x: 0, y: 0, width: 50, height: 50 } }]
			},
			{ strokesDirty: true }
		);

		expect(txLog).toHaveLength(1);
		expect(txLog[0].storeNames).toEqual(['state']);
		expect(txLog[0].puts).toEqual([
			{ store: 'state', key: 'meta' },
			{ store: 'state', key: 'strokes' }
		]);
		expect(txLog[0].deletes).toEqual([{ store: 'state', key: 'current' }]);
		expect(txLog[0].clears).toEqual([]);
		expect(stores.get('state')?.has('current')).toBe(false);
		expect(stores.get('images')?.get('img-1')).toBe(blob);

		// Metadata-only save does not touch state["strokes"] or IMAGES_STORE
		txLog.length = 0;
		await saveCanvasState(
			{
				camera: { x: 100, y: 120, zoom: 3 },
				strokes: [],
				captures: [],
				imageRefs: [{ id: 'img-1', rect: { x: 0, y: 0, width: 50, height: 50 } }]
			},
			{ strokesDirty: false }
		);
		expect(txLog).toHaveLength(1);
		expect(txLog[0].storeNames).toEqual(['state']);
		expect(txLog[0].puts).toEqual([{ store: 'state', key: 'meta' }]);
		expect(txLog[0].deletes).toEqual([]);
		expect((stores.get('state')?.get('strokes') as { strokes: Stroke[] }).strokes).toEqual([
			makeStroke('s1')
		]);
	});

	it('falls back to loading legacy state["current"] when state["meta"] is absent', async () => {
		const { stores } = installMockIndexedDb();
		const blob = makeBlob(64);
		const stroke = makeStroke('legacy-s1', 12);
		const capture = makeCapture('legacy-c1');
		stores.get('images')?.set('legacy-img', blob);
		stores.get('state')?.set('current', {
			schemaVersion: 1,
			camera: { x: 4, y: 8, zoom: 1.25 },
			strokes: [stroke],
			captures: [capture],
			imageRefs: [{ id: 'legacy-img', rect: { x: 1, y: 2, width: 30, height: 40 } }],
			updatedAt: 999
		});

		const loaded = await loadCanvasState();
		expect(loaded).toEqual({
			camera: { x: 4, y: 8, zoom: 1.25 },
			strokes: [stroke],
			captures: [capture],
			images: [{ id: 'legacy-img', rect: { x: 1, y: 2, width: 30, height: 40 }, blob }],
			updatedAt: 999,
			loadedFromLegacy: true
		});
	});

	it('saves and deletes individual images and enforces MAX_PERSISTED_SCREENSHOT_BYTES', async () => {
		const { stores } = installMockIndexedDb();

		expect(await saveCanvasImages([{ id: '', blob: makeBlob(10) }])).toEqual([]);
		expect(await saveCanvasImages([{ id: 'empty', blob: makeBlob(0) }])).toEqual([]);
		expect(
			await saveCanvasImages([
				{ id: 'too-big', blob: makeBlob(MAX_PERSISTED_SCREENSHOT_BYTES + 1) }
			])
		).toEqual([]);

		const sixMb = 6 * 1024 * 1024;
		const fiveMb = 5 * 1024 * 1024;
		expect(await saveCanvasImages([{ id: 'img-1', blob: makeBlob(sixMb) }])).toEqual(['img-1']);
		expect(await saveCanvasImages([{ id: 'img-2', blob: makeBlob(fiveMb) }])).toEqual([]);
		expect(stores.get('images')?.has('img-2')).toBe(false);

		// Replacing existing image counts its replacement size, not double
		expect(await saveCanvasImages([{ id: 'img-1', blob: makeBlob(sixMb) }])).toEqual(['img-1']);

		await deleteCanvasImages(['img-1']);
		expect(stores.get('images')?.has('img-1')).toBe(false);
		expect(await saveCanvasImages([{ id: 'img-2', blob: makeBlob(fiveMb) }])).toEqual(['img-2']);
	});

	it('wipes both stores and returns null on incompatible schemaVersion or corrupt state', async () => {
		const { stores } = installMockIndexedDb();
		const cases: unknown[] = [
			{
				schemaVersion: 99,
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [],
				captures: [],
				imageRefs: [],
				updatedAt: Date.now()
			},
			'corrupt-string',
			{
				schemaVersion: 1,
				camera: { x: 0, y: 0, zoom: 0 },
				strokes: [],
				captures: [],
				imageRefs: [],
				updatedAt: Date.now()
			},
			{
				schemaVersion: 1,
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [{ id: 'bad-stroke' }],
				captures: [],
				imageRefs: [],
				updatedAt: Date.now()
			}
		];

		for (const badState of cases) {
			stores.get('state')?.set('current', badState);
			stores.get('images')?.set('img-1', makeBlob(16));

			const loaded = await loadCanvasState();
			expect(loaded).toBeNull();
			expect(stores.get('state')?.size).toBe(0);
			expect(stores.get('images')?.size).toBe(0);
		}
	});

	it('deletes the database and returns null when required stores are missing', async () => {
		const { deletedDbs } = installMockIndexedDb({ missingStores: true });

		const loaded = await loadCanvasState();
		expect(loaded).toBeNull();
		await vi.waitFor(() => {
			expect(deletedDbs).toContain('deriv-scratchpad');
		});
	});

	it('clears stored data in clearCanvasState and deletes DB in deleteCanvasDatabase', async () => {
		const { stores, deletedDbs } = installMockIndexedDb();
		await saveCanvasImages([{ id: 'img-1', blob: makeBlob(32) }]);
		await saveCanvasState({
			camera: { x: 1, y: 2, zoom: 1 },
			strokes: [makeStroke('s1')],
			captures: [],
			imageRefs: [{ id: 'img-1', rect: { x: 0, y: 0, width: 10, height: 10 } }]
		});

		await clearCanvasState();
		expect(stores.get('state')?.size).toBe(0);
		expect(stores.get('images')?.size).toBe(0);
		expect(await loadCanvasState()).toBeNull();

		await deleteCanvasDatabase();
		expect(deletedDbs).toContain('deriv-scratchpad');
	});

	it('returns false from saveCanvasState when the IndexedDB write fails and rejects deleteCanvasDatabase on error or blocked', async () => {
		const { mockIdb, setAbortReadWrite } = installMockIndexedDb();
		setAbortReadWrite(true);

		const saved = await saveCanvasState({
			camera: { x: 1, y: 2, zoom: 1 },
			strokes: [makeStroke('s1')],
			captures: [],
			imageRefs: []
		});
		expect(saved).toBe(false);

		mockIdb.deleteDatabase.mockImplementationOnce(() => {
			const req = {
				error: new Error('Disk error'),
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onblocked: null as (() => void) | null
			};
			queueMicrotask(() => req.onerror?.());
			return req;
		});
		await expect(deleteCanvasDatabase()).rejects.toThrow('Disk error');

		mockIdb.deleteDatabase.mockImplementationOnce(() => {
			const req = {
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onblocked: null as (() => void) | null
			};
			queueMicrotask(() => req.onblocked?.());
			return req;
		});
		await expect(deleteCanvasDatabase()).rejects.toThrow(/blocked/i);
	});

	it('batches image saves and deletes in a single readwrite transaction with zero getAll scans after hydration', async () => {
		const { stores, txLog, stats } = installMockIndexedDb();

		// Pre-populate legacy image blob with no imageSizes metadata to verify one-time hydration
		stores.get('images')?.set('legacy-1', makeBlob(1024));
		expect(await saveCanvasImages([{ id: 'img-a', blob: makeBlob(2048) }])).toEqual(['img-a']);
		expect(stats.getAllCalls).toBe(1);
		expect(stores.get('state')?.get('imageSizes')).toEqual({
			'legacy-1': 1024,
			'img-a': 2048
		});

		// Subsequent batched save runs 1 readwrite tx and 0 getAll calls
		txLog.length = 0;
		stats.getAllCalls = 0;
		const saved = await saveCanvasImages([
			{ id: 'img-b', blob: makeBlob(4096) },
			{ id: 'img-c', blob: makeBlob(8192) }
		]);
		expect(saved).toEqual(['img-b', 'img-c']);
		expect(stats.getAllCalls).toBe(0);
		expect(txLog).toHaveLength(1);
		expect(txLog[0].storeNames).toEqual(['state', 'images']);
		expect(stores.get('state')?.get('imageSizes')).toEqual({
			'legacy-1': 1024,
			'img-a': 2048,
			'img-b': 4096,
			'img-c': 8192
		});

		// Batched delete runs 1 readwrite tx and updates imageSizes
		txLog.length = 0;
		await deleteCanvasImages(['img-a', 'img-b']);
		expect(txLog).toHaveLength(1);
		expect(txLog[0].storeNames).toEqual(['state', 'images']);
		expect(stores.get('images')?.has('img-a')).toBe(false);
		expect(stores.get('images')?.has('img-b')).toBe(false);
		expect(stores.get('state')?.get('imageSizes')).toEqual({
			'legacy-1': 1024,
			'img-c': 8192
		});
	});

	it('sweeps orphaned blobs from IMAGES_STORE and reconciles imageSizes on loadCanvasState without getAll', async () => {
		const { stores, stats } = installMockIndexedDb();
		const liveBlob = makeBlob(256);
		stores.get('images')?.set('img-live', liveBlob);
		stores.get('images')?.set('img-orphan', makeBlob(512));
		stores.get('state')?.set('imageSizes', { 'img-live': 256, 'img-orphan': 512 });
		await saveCanvasState({
			camera: { x: 0, y: 0, zoom: 1 },
			strokes: [],
			captures: [],
			imageRefs: [{ id: 'img-live', rect: { x: 0, y: 0, width: 50, height: 50 } }]
		});

		stats.getAllCalls = 0;
		const loaded = await loadCanvasState();
		expect(stats.getAllCalls).toBe(0);
		expect(stats.getAllKeysCalls).toBeGreaterThanOrEqual(1);
		expect(loaded?.images).toEqual([
			{ id: 'img-live', rect: { x: 0, y: 0, width: 50, height: 50 }, blob: liveBlob }
		]);
		expect(stores.get('images')?.has('img-orphan')).toBe(false);
		expect(stores.get('state')?.get('imageSizes')).toEqual({ 'img-live': 256 });
	});
});
