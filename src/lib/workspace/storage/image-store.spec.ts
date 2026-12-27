import { describe, expect, it, vi } from 'vitest';
import {
	findOrphanImageKeys,
	hydrateImageSizesFromStore,
	sameImageSizes,
	sumImageSizes
} from './image-store.ts';

function makeBlob(size: number): Blob {
	return new Blob([new Uint8Array(size)], { type: 'image/webp' });
}

describe('storage/image-store', () => {
	it('computes totals, compares size maps, and identifies orphan image keys', () => {
		expect(sumImageSizes({ a: 10, b: 25 })).toBe(35);
		expect(sameImageSizes({ a: 10, b: 25 }, { b: 25, a: 10 })).toBe(true);
		expect(sameImageSizes({ a: 10 }, { a: 11 })).toBe(false);
		expect(sameImageSizes({ a: 10 }, { a: 10, b: 0 })).toBe(false);

		expect(findOrphanImageKeys(['live', 'orphan', 42], new Set(['live']))).toEqual(['orphan']);
	});

	it('hydrates image sizes from parallel getAllKeys and getAll calls without nesting', async () => {
		const tx = { abort: vi.fn() } as unknown as IDBTransaction;
		const keys = ['img-1', 'non-blob', 99];
		const values = [makeBlob(128), 'invalid', makeBlob(256)];
		const callOrder: string[] = [];

		const store = {
			getAllKeys: () => {
				callOrder.push('getAllKeys');
				const req = {
					result: keys,
					error: null,
					onsuccess: null as (() => void) | null,
					onerror: null as (() => void) | null
				};
				queueMicrotask(() => req.onsuccess?.());
				return req;
			},
			getAll: () => {
				callOrder.push('getAll');
				const req = {
					result: values,
					error: null,
					onsuccess: null as (() => void) | null,
					onerror: null as (() => void) | null
				};
				queueMicrotask(() => req.onsuccess?.());
				return req;
			}
		} as unknown as IDBObjectStore;

		const hydrated = await new Promise<Record<string, number>>((resolve) => {
			hydrateImageSizesFromStore(tx, store, resolve);
		});

		expect(callOrder).toEqual(['getAllKeys', 'getAll']);
		expect(hydrated).toEqual({ 'img-1': 128 });
	});
});
