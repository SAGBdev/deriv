import { describe, expect, it, vi } from 'vitest';
import type { DecodedImageSurface } from '#lib/canvas/export.ts';
import type { CanvasImage } from './types.ts';
import { ViewportImageDecoder } from './viewport-image-decoder.ts';

function makeDeferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function makeMockBitmap(width = 100, height = 80) {
	const close = vi.fn();
	const bitmap = {
		width,
		height,
		close
	} as unknown as ImageBitmap;
	return { bitmap, close };
}

function makeImage(id: string, x: number, y: number, blob = new Blob([id])): CanvasImage {
	return {
		id,
		rect: { x, y, width: 100, height: 80 },
		persistedBlob: blob
	};
}

describe('ViewportImageDecoder', () => {
	it('decodes only images intersecting the viewport plus prefetch margin and decodes newly visible images after panning', async () => {
		const decodedIds: string[] = [];
		const visible = makeImage('vis', 100, 100);
		const prefetch = makeImage('prefetch', 920, 100); // within 200px right margin of 800px viewport
		const farOffscreen = makeImage('off', 2500, 2500);
		const images = [visible, prefetch, farOffscreen];

		const decodeBlob = vi.fn(() => Promise.resolve(makeMockBitmap().bitmap));
		const decoder = new ViewportImageDecoder({
			decodeBlob,
			prefetchMarginPx: 200,
			maxConcurrency: 2,
			onDecoded: (id, _blob, surface) => {
				decodedIds.push(id);
				const target = images.find((img) => img.id === id);
				if (target) target.canvas = surface;
				return true;
			}
		});

		decoder.syncViewport(images, { x: 0, y: 0, zoom: 1 }, 800, 600);
		await vi.waitFor(() => {
			expect(decodedIds).toEqual(['vis', 'prefetch']);
		});
		expect(decodeBlob).toHaveBeenCalledTimes(2);
		expect(farOffscreen.canvas).toBeUndefined();

		// Pan camera to bring farOffscreen (2500, 2500) into view
		decoder.syncViewport(images, { x: 2300, y: 2300, zoom: 1 }, 800, 600);
		await vi.waitFor(() => {
			expect(decodedIds).toEqual(['vis', 'prefetch', 'off']);
		});
		expect(decodeBlob).toHaveBeenCalledTimes(3);
	});

	it('enforces bounded concurrency and prioritizes in-viewport images ahead of prefetch-margin images', async () => {
		const started: Blob[] = [];
		const deferreds = new Map<Blob, ReturnType<typeof makeDeferred<DecodedImageSurface>>>();

		const prefetchImg = makeImage('prefetch-1', 850, 100);
		const visImg1 = makeImage('vis-1', 350, 260); // closest to center (400, 300)
		const visImg2 = makeImage('vis-2', 50, 50);
		const images = [prefetchImg, visImg2, visImg1];

		const decoder = new ViewportImageDecoder({
			maxConcurrency: 2,
			prefetchMarginPx: 200,
			decodeBlob: (blob) => {
				started.push(blob);
				const d = makeDeferred<DecodedImageSurface>();
				deferreds.set(blob, d);
				return d.promise;
			},
			onDecoded: () => true
		});

		decoder.syncViewport(images, { x: 0, y: 0, zoom: 1 }, 800, 600);

		// Bounded concurrency = 2, and in-viewport images start first
		expect(started).toEqual([visImg1.persistedBlob, visImg2.persistedBlob]);

		// Completing one frees a slot for prefetchImg
		deferreds.get(visImg1.persistedBlob!)!.resolve(makeMockBitmap().bitmap);
		await vi.waitFor(() => {
			expect(started).toHaveLength(3);
		});
		expect(started[2]).toBe(prefetchImg.persistedBlob);
	});

	it('closes ImageBitmap and ignores results when reset or disposed before decode finishes', async () => {
		const deferred = makeDeferred<DecodedImageSurface>();
		const onDecoded = vi.fn(() => true);
		const img = makeImage('vis', 50, 50);

		const decoder = new ViewportImageDecoder({
			decodeBlob: () => deferred.promise,
			onDecoded
		});

		decoder.syncViewport([img], { x: 0, y: 0, zoom: 1 }, 800, 600);
		decoder.reset();

		const { bitmap: staleBitmap, close } = makeMockBitmap();
		deferred.resolve(staleBitmap);
		await Promise.resolve();
		await Promise.resolve();

		expect(onDecoded).not.toHaveBeenCalled();
		expect(close).toHaveBeenCalledTimes(1);
	});

	it('does not repeatedly retry decoding a corrupt blob', async () => {
		const img = makeImage('corrupt', 50, 50);
		const decodeBlob = vi.fn(() => Promise.reject(new Error('corrupt image')));
		const decoder = new ViewportImageDecoder({
			decodeBlob,
			onDecoded: () => true
		});

		decoder.syncViewport([img], { x: 0, y: 0, zoom: 1 }, 800, 600);
		await vi.waitFor(() => {
			expect(decodeBlob).toHaveBeenCalledTimes(1);
		});

		// Subsequent viewport syncs skip the failed blob
		decoder.syncViewport([img], { x: 10, y: 10, zoom: 1 }, 800, 600);
		await Promise.resolve();
		expect(decodeBlob).toHaveBeenCalledTimes(1);
	});
});
