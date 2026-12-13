import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearModelCaches } from './cache';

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
