import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import { deleteCanvasDatabase } from './idb-client.ts';
import { clearCanvasState, loadCanvasState, saveCanvasState } from './state-store.ts';

function makeStroke(id: string): Stroke {
	return {
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x: 0, y: 0, width: 10, height: 10 },
		points: [{ x: 0, y: 0, pressure: 0.5 }]
	};
}

function installMinimalIdb() {
	const stores = new Map<string, Map<string, unknown>>([
		['state', new Map()],
		['images', new Map()]
	]);
	const db = {
		objectStoreNames: { contains: (name: string) => stores.has(name) },
		createObjectStore: (name: string) => stores.set(name, new Map()),
		close: vi.fn(),
		onclose: null as (() => void) | null,
		onversionchange: null as (() => void) | null,
		transaction(storeNames: string | string[], mode: string) {
			void storeNames;
			const ops: Array<() => void> = [];
			let pendingReads = 0;
			let finished = false;
			const maybeComplete = () => {
				if (finished || mode !== 'readwrite' || pendingReads > 0) return;
				finished = true;
				for (const op of ops) op();
				tx.oncomplete?.();
			};
			const tx = {
				oncomplete: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onabort: null as (() => void) | null,
				abort() {
					finished = true;
					tx.onabort?.();
				},
				objectStore(name: string) {
					const map = stores.get(name)!;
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
						getAllKeys() {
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
						put: (value: unknown, key: string) => ops.push(() => map.set(key, value)),
						delete: (key: string) => ops.push(() => map.delete(key)),
						clear: () => ops.push(() => map.clear())
					};
				}
			};
			if (mode === 'readwrite') queueMicrotask(() => maybeComplete());
			return tx;
		}
	};
	vi.stubGlobal('indexedDB', {
		open: () => {
			const req = {
				result: db,
				onupgradeneeded: null as (() => void) | null,
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null
			};
			queueMicrotask(() => {
				req.onupgradeneeded?.();
				req.onsuccess?.();
			});
			return req;
		},
		deleteDatabase: () => {
			const req = {
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null,
				onblocked: null as (() => void) | null
			};
			queueMicrotask(() => req.onsuccess?.());
			return req;
		}
	});
	return stores;
}

describe('storage/state-store', () => {
	afterEach(async () => {
		await deleteCanvasDatabase();
		vi.unstubAllGlobals();
	});

	it('flags split meta missing strokes as loadedFromLegacy and clears both stores', async () => {
		const stores = installMinimalIdb();
		stores.get('state')?.set('meta', {
			schemaVersion: 1,
			camera: { x: 2, y: 3, zoom: 1 },
			captures: [],
			imageRefs: [],
			updatedAt: 50
		});

		const loaded = await loadCanvasState();
		expect(loaded).toEqual({
			camera: { x: 2, y: 3, zoom: 1 },
			strokes: [],
			captures: [],
			images: [],
			updatedAt: 50,
			loadedFromLegacy: true
		});

		await saveCanvasState({
			camera: { x: 4, y: 5, zoom: 1 },
			strokes: [makeStroke('s1')],
			captures: [],
			imageRefs: []
		});
		expect(stores.get('state')?.has('strokes')).toBe(true);

		await clearCanvasState();
		expect(stores.get('state')?.size).toBe(0);
		expect(stores.get('images')?.size).toBe(0);
	});
});
