import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearModelCaches, formatByteSize, inspectModelCaches } from './cache';

describe('clearModelCaches', () => {
	const originalCaches = globalThis.caches;

	afterEach(() => {
		Object.defineProperty(globalThis, 'caches', {
			value: originalCaches,
			configurable: true,
			writable: true
		});
	});

	it('deletes transformers and onnx caches while leaving unrelated caches intact', async () => {
		const deleted: string[] = [];
		const mockCaches = {
			keys: vi.fn().mockResolvedValue(['transformers-cache', 'onnx-models', 'app-static-v1']),
			delete: vi.fn().mockImplementation((name: string) => {
				deleted.push(name);
				return Promise.resolve(true);
			})
		};

		Object.defineProperty(globalThis, 'caches', {
			value: mockCaches,
			configurable: true,
			writable: true
		});

		const result = await clearModelCaches();
		expect(result.supported).toBe(true);
		expect(result.deletedCaches).toEqual(['transformers-cache', 'onnx-models']);
		expect(deleted).not.toContain('app-static-v1');
	});
});

describe('inspectModelCaches', () => {
	const originalCaches = globalThis.caches;

	afterEach(() => {
		Object.defineProperty(globalThis, 'caches', {
			value: originalCaches,
			configurable: true,
			writable: true
		});
	});

	it('marks models as cached only when ONNX weight files are present and sums content-length bytes', async () => {
		const entriesByUrl = new Map<string, number>([
			[
				'https://huggingface.co/strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage/resolve/main/config.json',
				2048
			],
			[
				'https://huggingface.co/strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage/resolve/main/encoder_model.onnx',
				73 * 1024 * 1024
			],
			// Partial download: config only, no .onnx weight
			['https://huggingface.co/Xenova/texify/resolve/main/config.json', 4096]
		]);

		const transformersCache = {
			keys: vi.fn().mockResolvedValue([...entriesByUrl.keys()].map((url) => ({ url }) as Request)),
			match: vi.fn().mockImplementation((req: Request) => {
				const len = entriesByUrl.get(req.url);
				return Promise.resolve(
					len !== undefined
						? { headers: new Headers({ 'content-length': String(len) }) }
						: undefined
				);
			})
		};

		const unrelatedCache = {
			keys: vi
				.fn()
				.mockResolvedValue([{ url: 'https://huggingface.co/alephpi/FormulaNet/model.onnx' }]),
			match: vi.fn()
		};

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockResolvedValue(['transformers-cache', 'app-static-v1']),
				open: vi
					.fn()
					.mockImplementation((name: string) =>
						Promise.resolve(name === 'transformers-cache' ? transformersCache : unrelatedCache)
					)
			},
			configurable: true,
			writable: true
		});

		const snapshot = await inspectModelCaches([
			{ id: 'pix2text', modelId: 'strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage' },
			{ id: 'texify', modelId: 'Xenova/texify' },
			{ id: 'formulanet', modelId: 'alephpi/FormulaNet' }
		]);

		expect(snapshot.supported).toBe(true);
		expect(snapshot.cachedCount).toBe(1);
		expect(snapshot.entries.pix2text.cached).toBe(true);
		expect(snapshot.entries.pix2text.fileCount).toBe(2);
		expect(snapshot.entries.pix2text.bytes).toBe(2048 + 73 * 1024 * 1024);
		expect(snapshot.entries.texify.cached).toBe(false);
		expect(snapshot.entries.formulanet.cached).toBe(false);
		expect(snapshot.totalBytes).toBe(2048 + 73 * 1024 * 1024);
		expect(unrelatedCache.keys).not.toHaveBeenCalled();
	});

	it('returns supported: false when Cache API is unavailable', async () => {
		Object.defineProperty(globalThis, 'caches', {
			value: undefined,
			configurable: true,
			writable: true
		});

		const snapshot = await inspectModelCaches([{ id: 'texify', modelId: 'Xenova/texify' }]);
		expect(snapshot.supported).toBe(false);
		expect(snapshot.cachedCount).toBe(0);
		expect(snapshot.entries.texify.cached).toBe(false);
	});

	it('parallelizes caches.open, cache.keys, and cache.match across caches and entries', async () => {
		let inFlightOpens = 0;
		let maxConcurrentOpens = 0;
		let inFlightMatches = 0;
		let maxConcurrentMatches = 0;

		const openResolvers: Array<() => void> = [];
		const matchResolvers: Array<() => void> = [];

		const createDeferredCache = (urls: Array<[string, number]>) => ({
			keys: vi.fn().mockResolvedValue(urls.map(([url]) => ({ url }) as Request)),
			match: vi.fn().mockImplementation((req: Request) => {
				inFlightMatches += 1;
				maxConcurrentMatches = Math.max(maxConcurrentMatches, inFlightMatches);
				const found = urls.find(([url]) => url === req.url);
				return new Promise((resolve) => {
					matchResolvers.push(() => {
						inFlightMatches -= 1;
						resolve(
							found ? { headers: new Headers({ 'content-length': String(found[1]) }) } : undefined
						);
					});
					if (matchResolvers.length === 3) {
						for (const fn of matchResolvers) fn();
					}
				});
			})
		});

		const cacheMap = new Map([
			[
				'transformers-cache',
				createDeferredCache([
					['https://huggingface.co/Xenova/texify/resolve/main/config.json', 1000],
					['https://huggingface.co/Xenova/texify/resolve/main/encoder.onnx', 5000]
				])
			],
			[
				'onnx-runtime-cache',
				createDeferredCache([['https://huggingface.co/alephpi/FormulaNet/model.onnx', 8000]])
			]
		]);

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockResolvedValue(['transformers-cache', 'onnx-runtime-cache']),
				open: vi.fn().mockImplementation((name: string) => {
					inFlightOpens += 1;
					maxConcurrentOpens = Math.max(maxConcurrentOpens, inFlightOpens);
					return new Promise((resolve) => {
						openResolvers.push(() => {
							inFlightOpens -= 1;
							resolve(cacheMap.get(name));
						});
						if (openResolvers.length === 2) {
							for (const fn of openResolvers) fn();
						}
					});
				})
			},
			configurable: true,
			writable: true
		});

		const snapshot = await inspectModelCaches([
			{ id: 'texify', modelId: 'Xenova/texify' },
			{ id: 'formulanet', modelId: 'alephpi/FormulaNet' }
		]);

		expect(maxConcurrentOpens).toBe(2);
		expect(maxConcurrentMatches).toBe(3);
		expect(snapshot.supported).toBe(true);
		expect(snapshot.cachedCount).toBe(2);
		expect(snapshot.entries.texify.bytes).toBe(6000);
		expect(snapshot.entries.formulanet.bytes).toBe(8000);
		expect(snapshot.totalBytes).toBe(14000);
	});

	it('returns supported: false when caches.keys throws in clearModelCaches', async () => {
		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockRejectedValue(new DOMException('Denied', 'SecurityError')),
				delete: vi.fn()
			},
			configurable: true,
			writable: true
		});

		await expect(clearModelCaches()).resolves.toEqual({
			deletedCaches: [],
			supported: false
		});
	});
});

describe('formatByteSize', () => {
	it('formats byte counts into human-readable units', () => {
		expect(formatByteSize(0)).toBe('0 B');
		expect(formatByteSize(512)).toBe('512 B');
		expect(formatByteSize(15 * 1024)).toBe('15 KB');
		expect(formatByteSize(73 * 1024 * 1024)).toBe('73 MB');
		expect(formatByteSize(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB');
	});
});
