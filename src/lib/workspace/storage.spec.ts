import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	clearCanvasState,
	deleteCanvasDatabase,
	deleteCanvasImage,
	loadCanvasState,
	MAX_PERSISTED_SCREENSHOT_BYTES,
	saveCanvasImage,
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
		comment: 'given',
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

			const tx = {
				oncomplete: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onabort: null as (() => void) | null,
				objectStore(storeName: string) {
					const map = stores.get(storeName);
					if (!map) throw new Error(`Unknown store: ${storeName}`);
					return {
						get(key: string) {
							const req = {
								result: map.get(key),
								error: null,
								onsuccess: null as (() => void) | null,
								onerror: null as (() => void) | null
							};
							queueMicrotask(() => req.onsuccess?.());
							return req;
						},
						getAll() {
							const req = {
								result: [...map.values()],
								error: null,
								onsuccess: null as (() => void) | null,
								onerror: null as (() => void) | null
							};
							queueMicrotask(() => req.onsuccess?.());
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
				queueMicrotask(() => {
					txLog.push(entry);
					for (const op of ops) op();
					tx.oncomplete?.();
				});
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
	return { stores, txLog, deletedDbs, mockIdb, mockDb };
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
		const link = { id: 'l1', fromId: 'c1', toId: 'c2', label: 'simplify' };

		expect(await saveCanvasImage('img-1', blob)).toBe(true);
		await saveCanvasState({
			camera: { x: 10, y: -5, zoom: 1.5 },
			strokes: [stroke],
			captures: [capture],
			links: [link],
			imageRefs: [{ id: 'img-1', rect: { x: 5, y: 15, width: 200, height: 100 } }]
		});

		expect(mockIdb.open).toHaveBeenCalledWith('deriv-scratchpad', 1);
		expect(stores.get('state')?.has('current')).toBe(true);
		expect(stores.get('images')?.get('img-1')).toBe(blob);

		const loaded = await loadCanvasState();
		expect(loaded).not.toBeNull();
		expect(loaded?.camera).toEqual({ x: 10, y: -5, zoom: 1.5 });
		expect(loaded?.strokes).toEqual([stroke]);
		expect(loaded?.captures).toEqual([capture]);
		expect(loaded?.links).toEqual([link]);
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
			links: [],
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

	it('writes only state["current"] on saveCanvasState without touching image blobs', async () => {
		const { txLog, stores } = installMockIndexedDb();
		const blob = makeBlob(128);
		await saveCanvasImage('img-1', blob);
		txLog.length = 0;

		await saveCanvasState({
			camera: { x: 50, y: 60, zoom: 2 },
			strokes: [makeStroke('s1')],
			captures: [],
			links: [],
			imageRefs: [{ id: 'img-1', rect: { x: 0, y: 0, width: 50, height: 50 } }]
		});

		expect(txLog).toHaveLength(1);
		expect(txLog[0].storeNames).toEqual(['state']);
		expect(txLog[0].puts).toEqual([{ store: 'state', key: 'current' }]);
		expect(txLog[0].deletes).toEqual([]);
		expect(txLog[0].clears).toEqual([]);
		expect(stores.get('images')?.get('img-1')).toBe(blob);
	});

	it('saves and deletes individual images and enforces MAX_PERSISTED_SCREENSHOT_BYTES', async () => {
		const { stores } = installMockIndexedDb();

		expect(await saveCanvasImage('', makeBlob(10))).toBe(false);
		expect(await saveCanvasImage('empty', makeBlob(0))).toBe(false);
		expect(await saveCanvasImage('too-big', makeBlob(MAX_PERSISTED_SCREENSHOT_BYTES + 1))).toBe(
			false
		);

		const sixMb = 6 * 1024 * 1024;
		const fiveMb = 5 * 1024 * 1024;
		expect(await saveCanvasImage('img-1', makeBlob(sixMb))).toBe(true);
		expect(await saveCanvasImage('img-2', makeBlob(fiveMb))).toBe(false);
		expect(stores.get('images')?.has('img-2')).toBe(false);

		// Replacing existing image counts its replacement size, not double
		expect(await saveCanvasImage('img-1', makeBlob(sixMb))).toBe(true);

		await deleteCanvasImage('img-1');
		expect(stores.get('images')?.has('img-1')).toBe(false);
		expect(await saveCanvasImage('img-2', makeBlob(fiveMb))).toBe(true);
	});

	it('wipes both stores and returns null on incompatible schemaVersion or corrupt state', async () => {
		const { stores } = installMockIndexedDb();
		const cases: unknown[] = [
			{
				schemaVersion: 99,
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [],
				captures: [],
				links: [],
				imageRefs: [],
				updatedAt: Date.now()
			},
			'corrupt-string',
			{
				schemaVersion: 1,
				camera: { x: 0, y: 0, zoom: 0 },
				strokes: [],
				captures: [],
				links: [],
				imageRefs: [],
				updatedAt: Date.now()
			},
			{
				schemaVersion: 1,
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [{ id: 'bad-stroke' }],
				captures: [],
				links: [],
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
		await saveCanvasImage('img-1', makeBlob(32));
		await saveCanvasState({
			camera: { x: 1, y: 2, zoom: 1 },
			strokes: [makeStroke('s1')],
			captures: [],
			links: [],
			imageRefs: [{ id: 'img-1', rect: { x: 0, y: 0, width: 10, height: 10 } }]
		});

		await clearCanvasState();
		expect(stores.get('state')?.size).toBe(0);
		expect(stores.get('images')?.size).toBe(0);
		expect(await loadCanvasState()).toBeNull();

		await deleteCanvasDatabase();
		expect(deletedDbs).toContain('deriv-scratchpad');
	});
});
