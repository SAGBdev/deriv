import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetToast, toastStore } from '#lib/ui/toast.svelte.ts';
import { OnnxModelCacheStore } from './cache-store.svelte';
import { ONNX_MODEL_PRESETS } from './onnx';
import { getSharedOcrContext, OcrContext, resetSharedOcrContext } from './runtime.svelte';
import { OcrSettingsRepository } from './settings-repository';
import { OcrSettingsStore } from './settings.svelte';
import { FakeWorker } from './test-helpers';

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	width: 100,
	height: 40
};

describe('OcrSettingsStore metadata and persistence', () => {
	it('exposes provider options, Ollama defaults, BYOK vendors, and dynamic API key placeholder', () => {
		const store = new OcrSettingsStore();
		expect(store.providerOptions.map((o) => o.id)).toEqual(['onnx-worker', 'ollama', 'byok']);
		expect(store.ollamaDefaults.url).toBe('http://localhost:11434');
		expect(store.ollamaDefaults.model).toBe('qwen2.5vl');
		expect(store.ollamaOriginExample.length).toBeGreaterThan(0);
		expect(store.byokVendors.map((v) => v.id)).toEqual(['gemini', 'openai']);
		expect(store.byokApiKeyPlaceholder).toBe('AIza…');

		store.setByokApiKey('test-key');
		store.setByokVendor('gemini');
		expect(store.byokApiKey).toBe('test-key');

		store.setByokVendor('openai');
		expect(store.byokApiKey).toBe('');
		expect(store.byokApiKeyPlaceholder).toBe('sk-…');
	});

	it('resolves selection labels independently from global activeProviderId', () => {
		const store = new OcrSettingsStore();
		store.setProviderId('ollama');
		expect(store.getSelectionLabel(null)).toBe(store.ollamaModel);
		expect(
			store.getSelectionLabel({
				providerId: 'onnx-worker',
				onnxPresetId: ONNX_MODEL_PRESETS[0].id
			})
		).toBe(ONNX_MODEL_PRESETS[0].label);
	});

	it('resets settings back to defaults and clears persisted storage', () => {
		const map = new Map<string, string>();
		const storage = {
			getItem: (key: string) => map.get(key) ?? null,
			setItem: (key: string, value: string) => {
				map.set(key, value);
			},
			removeItem: (key: string) => {
				map.delete(key);
			}
		};
		const repository = new OcrSettingsRepository({ storage });
		const store = new OcrSettingsStore({ repository });
		store.setProviderId('ollama');
		store.setOllamaModel('custom-model');
		expect(map.has('deriv:ocr-settings:v1')).toBe(true);

		store.resetSettings();

		expect(store.activeProviderId).toBe('onnx-worker');
		expect(store.ollamaModel).toBe('qwen2.5vl');
		expect(map.get('deriv:ocr-settings:v1')).toBeUndefined();
	});
});

describe('OnnxModelCacheStore view-models and scanning', () => {
	const originalCaches = globalThis.caches;

	afterEach(() => {
		Object.defineProperty(globalThis, 'caches', {
			value: originalCaches,
			configurable: true,
			writable: true
		});
	});

	it('formats presetItems with cached size or sizeHint fallback, cacheSummaryNote, and flushCacheDisabled', async () => {
		const preset = ONNX_MODEL_PRESETS[0];
		let hasModel = true;
		let contentLength: string | null = String(73 * 1024 * 1024);

		const mockCache = {
			keys: vi
				.fn()
				.mockImplementation(() =>
					Promise.resolve(
						hasModel
							? [{ url: `https://huggingface.co/${preset.modelId}/resolve/main/model.onnx` }]
							: []
					)
				),
			match: vi.fn().mockImplementation(() =>
				Promise.resolve({
					headers: contentLength ? new Headers({ 'content-length': contentLength }) : new Headers()
				})
			)
		};

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi
					.fn()
					.mockImplementation(() => Promise.resolve(hasModel ? ['transformers-cache'] : [])),
				open: vi.fn().mockResolvedValue(mockCache),
				delete: vi.fn().mockImplementation(() => {
					hasModel = false;
					return Promise.resolve(true);
				})
			},
			configurable: true,
			writable: true
		});

		const cache = new OnnxModelCacheStore();
		await cache.refreshCacheStatus();

		expect(cache.cachedModelCount).toBe(1);
		expect(cache.flushCacheDisabled).toBe(false);
		expect(cache.cacheSummaryNote).toContain('1 of 4 models cached in browser (73 MB)');
		expect(cache.presetItems[0].badgeLabel).toBe('Cached · 73 MB');
		expect(cache.presetItems[1].badgeLabel).toBe(ONNX_MODEL_PRESETS[1].sizeHint);

		contentLength = null;
		await cache.refreshCacheStatus({ force: true });
		expect(cache.presetItems[0].badgeLabel).toBe(`Cached · ${preset.sizeHint}`);

		await cache.flushCache();
		expect(cache.cachedModelCount).toBe(0);
		expect(cache.flushCacheDisabled).toBe(true);
		expect(cache.cacheSummaryNote).toContain('No models cached yet.');
	});

	it('deduplicates concurrent refreshCacheStatus calls into a single CacheStorage scan', async () => {
		let resolveKeys!: (keys: string[]) => void;
		const keysMock = vi.fn().mockImplementation(
			() =>
				new Promise<string[]>((resolve) => {
					resolveKeys = resolve;
				})
		);

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: keysMock,
				open: vi.fn()
			},
			configurable: true,
			writable: true
		});

		const cache = new OnnxModelCacheStore();
		// Constructor already kicked off one refreshCacheStatus()
		const p1 = cache.refreshCacheStatus();
		const p2 = cache.refreshCacheStatus();
		const p3 = cache.refreshCacheStatus();

		expect(keysMock).toHaveBeenCalledTimes(1);
		expect(p1).toBe(p2);
		expect(p2).toBe(p3);

		resolveKeys([]);
		await Promise.all([p1, p2, p3]);
		expect(cache.cacheChecked).toBe(true);

		keysMock.mockResolvedValueOnce([]);
		await cache.refreshCacheStatus();
		expect(keysMock).toHaveBeenCalledTimes(2);
	});
});

describe('OcrContext and OcrRuntime lifecycle', () => {
	const originalCaches = globalThis.caches;

	afterEach(() => {
		resetSharedOcrContext();
		Object.defineProperty(globalThis, 'caches', {
			value: originalCaches,
			configurable: true,
			writable: true
		});
	});

	it('updates reactive modelOptions and cache state when a preset is cached and cleared', async () => {
		const preset = ONNX_MODEL_PRESETS[0];
		let hasModel = true;

		const mockCache = {
			keys: vi
				.fn()
				.mockImplementation(() =>
					Promise.resolve(
						hasModel
							? [{ url: `https://huggingface.co/${preset.modelId}/resolve/main/model.onnx` }]
							: []
					)
				),
			match: vi.fn().mockResolvedValue({
				headers: new Headers({ 'content-length': String(73 * 1024 * 1024) })
			})
		};

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi
					.fn()
					.mockImplementation(() => Promise.resolve(hasModel ? ['transformers-cache'] : [])),
				open: vi.fn().mockResolvedValue(mockCache),
				delete: vi.fn().mockImplementation(() => {
					hasModel = false;
					return Promise.resolve(true);
				})
			},
			configurable: true,
			writable: true
		});

		const ctx = new OcrContext();
		const byokBefore = ctx.modelOptions.find((o) => o.value === 'byok');
		expect(byokBefore?.label).toContain('(no key)');
		ctx.settings.setByokApiKey('test-key');
		expect(ctx.modelOptions.find((o) => o.value === 'byok')?.label).not.toContain('(no key)');

		await ctx.cache.refreshCacheStatus();
		expect(ctx.activeModelCacheState).toBe('cached');
		expect(ctx.cache.isPresetCached(preset.id)).toBe(true);
		expect(
			ctx.modelOptions.find((opt) => opt.value === `onnx-worker:${preset.id}`)?.label
		).toContain('Cached');

		await ctx.runtime.flushCache();
		expect(ctx.activeModelCacheState).toBe('uncached');
		expect(ctx.modelOptions.find((opt) => opt.value === `onnx-worker:${preset.id}`)?.label).toBe(
			preset.label
		);
		ctx.dispose();
	});

	it('skips post-OCR refreshCacheStatus when the used ONNX preset is already marked cached', async () => {
		const preset = ONNX_MODEL_PRESETS[0];
		const keysMock = vi.fn().mockResolvedValue(['transformers-cache']);
		const mockCache = {
			keys: vi
				.fn()
				.mockResolvedValue([
					{ url: `https://huggingface.co/${preset.modelId}/resolve/main/model.onnx` }
				]),
			match: vi.fn().mockResolvedValue({
				headers: new Headers({ 'content-length': String(73 * 1024 * 1024) })
			})
		};

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: keysMock,
				open: vi.fn().mockResolvedValue(mockCache)
			},
			configurable: true,
			writable: true
		});

		const worker = new FakeWorker();
		const ctx = new OcrContext({ workerFactory: () => worker });
		await ctx.cache.refreshCacheStatus();

		expect(ctx.cache.isPresetCached(preset.id)).toBe(true);
		const scansBefore = keysMock.mock.calls.length;

		const promise1 = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(worker.posted).toHaveLength(1);
		});
		const req1 = worker.posted[0];
		worker.emitMessage({ type: 'result', id: req1.id, rawText: 'x^2', device: 'wasm' });
		await promise1;

		await Promise.resolve();
		expect(keysMock).toHaveBeenCalledTimes(scansBefore);

		const secondPreset = ONNX_MODEL_PRESETS[1];
		const promise2 = ctx.runtime.recognize(dummyInput, {
			providerId: 'onnx-worker',
			onnxPresetId: secondPreset.id
		});
		await vi.waitFor(() => {
			expect(worker.posted).toHaveLength(2);
		});
		const req2 = worker.posted[1];
		worker.emitMessage({ type: 'result', id: req2.id, rawText: 'y^2', device: 'wasm' });
		await promise2;

		expect(keysMock).toHaveBeenCalledTimes(scansBefore + 1);
		ctx.dispose();
	});

	it('defers ONNX worker disposal until all in-flight recognitions settle when switching providers', async () => {
		const workers: FakeWorker[] = [];
		const ctx = new OcrContext({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});

		const first = ctx.runtime.recognize(dummyInput, null);
		const second = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(1);
			expect(workers[0].posted).toHaveLength(2);
		});

		ctx.settings.setProviderId('ollama');
		expect(workers[0].terminated).toBe(false);

		const [req1, req2] = workers[0].posted;
		workers[0].emitMessage({ type: 'result', id: req1.id, rawText: 'x^2', device: 'wasm' });
		await expect(first).resolves.toMatchObject({ latex: 'x^2' });
		expect(workers[0].terminated).toBe(false);

		workers[0].emitMessage({ type: 'result', id: req2.id, rawText: 'y^2', device: 'wasm' });
		await expect(second).resolves.toMatchObject({ latex: 'y^2' });
		expect(workers[0].terminated).toBe(true);

		// Switching back spawns a fresh worker on the next recognition
		ctx.settings.setProviderId('onnx-worker');
		const third = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(2);
		});
		ctx.dispose();
		expect(workers[1].terminated).toBe(true);
		await expect(third).rejects.toThrow();
	});

	it('cancels deferred disposal and reuses the existing worker if user switches back before settlement', async () => {
		const workers: FakeWorker[] = [];
		const ctx = new OcrContext({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});

		const first = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(1);
			expect(workers[0].posted).toHaveLength(1);
		});

		ctx.settings.setProviderId('ollama');
		expect(workers[0].terminated).toBe(false);

		// Switch back before the active job resolves
		ctx.settings.setProviderId('onnx-worker');
		const req1 = workers[0].posted[0];
		workers[0].emitMessage({ type: 'result', id: req1.id, rawText: 'a+b', device: 'wasm' });
		await expect(first).resolves.toMatchObject({ latex: 'a+b' });
		expect(workers[0].terminated).toBe(false);

		// Next recognition reuses the exact same worker instance
		const second = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers[0].posted).toHaveLength(2);
		});
		expect(workers).toHaveLength(1);
		const req2 = workers[0].posted[1];
		workers[0].emitMessage({ type: 'result', id: req2.id, rawText: 'c+d', device: 'wasm' });
		await expect(second).resolves.toMatchObject({ latex: 'c+d' });
		ctx.dispose();
	});

	it('aborts in-flight recognitions immediately on flushCache(), resetAll(), and dispose()', async () => {
		const workers: FakeWorker[] = [];
		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockResolvedValue([]),
				open: vi.fn(),
				delete: vi.fn()
			},
			configurable: true,
			writable: true
		});

		const ctx = new OcrContext({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});

		const job1 = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(1);
		});
		await ctx.runtime.flushCache();
		expect(workers[0].terminated).toBe(true);
		await expect(job1).rejects.toMatchObject({ name: 'AbortError' });

		const job2 = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(2);
		});
		await ctx.runtime.resetAll();
		expect(workers[1].terminated).toBe(true);
		await expect(job2).rejects.toMatchObject({ name: 'AbortError' });

		const job3 = ctx.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(3);
		});
		ctx.runtime.dispose();
		expect(workers[2].terminated).toBe(true);
		await expect(job3).rejects.toMatchObject({ name: 'AbortError' });
		ctx.dispose();
	});

	it('shares a single context via getSharedOcrContext and resets on resetSharedOcrContext', async () => {
		resetSharedOcrContext();
		const workers: FakeWorker[] = [];
		const a = getSharedOcrContext({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});
		const b = getSharedOcrContext();
		expect(a).toBe(b);

		const pending = a.runtime.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(1);
		});

		resetSharedOcrContext();
		expect(workers[0].terminated).toBe(true);
		void pending.catch(() => {});

		const c = getSharedOcrContext();
		expect(c).not.toBe(a);
		resetSharedOcrContext();
	});
});

describe('OcrRuntime lazy provider loading', () => {
	it('loads only the requested provider on recognize(), caches it, and keeps activeProviderLabel synchronous', async () => {
		const byokRecognize = vi.fn().mockResolvedValue({
			latex: 'x + 1',
			rawText: 'x + 1',
			providerId: 'byok' as const,
			durationMs: 1
		});
		const onnxLoader = vi.fn();
		const ollamaLoader = vi.fn();
		const byokLoader = vi.fn().mockResolvedValue({
			id: 'byok' as const,
			label: 'BYOK (Gemini / OpenAI)',
			recognize: byokRecognize
		});

		const ctx = new OcrContext({
			providerLoaders: {
				'onnx-worker': onnxLoader,
				ollama: ollamaLoader,
				byok: byokLoader
			}
		});

		expect(ctx.settings.activeProviderLabel).toBe('In-Browser ONNX');
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(ollamaLoader).not.toHaveBeenCalled();
		expect(byokLoader).not.toHaveBeenCalled();

		ctx.settings.setProviderId('byok');
		expect(ctx.settings.activeProviderLabel).toBe('BYOK (Gemini / OpenAI)');
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(byokLoader).not.toHaveBeenCalled();

		const first = await ctx.runtime.recognize(dummyInput, null);
		const second = await ctx.runtime.recognize(dummyInput, null);

		expect(first.latex).toBe('x + 1');
		expect(second.latex).toBe('x + 1');
		expect(byokLoader).toHaveBeenCalledTimes(1);
		expect(byokRecognize).toHaveBeenCalledTimes(2);
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(ollamaLoader).not.toHaveBeenCalled();
		ctx.dispose();
	});

	it('aborts immediately if cancelled while a provider chunk is still loading', async () => {
		let resolveProvider!: (provider: import('./types').OcrProvider) => void;
		const recognizeSpy = vi.fn<import('./types').OcrProvider['recognize']>();
		const ollamaLoader = vi.fn(
			() =>
				new Promise<import('./types').OcrProvider>((resolve) => {
					resolveProvider = resolve;
				})
		);

		const ctx = new OcrContext({
			providerLoaders: {
				ollama: ollamaLoader
			}
		});

		const ac = new AbortController();
		const pending = ctx.runtime.recognize(
			dummyInput,
			{ providerId: 'ollama' },
			{ signal: ac.signal }
		);
		expect(ollamaLoader).toHaveBeenCalledTimes(1);

		ac.abort();
		await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

		resolveProvider({
			id: 'ollama',
			label: 'Ollama (Local)',
			recognize: recognizeSpy
		});
		await Promise.resolve();
		expect(recognizeSpy).not.toHaveBeenCalled();
		ctx.dispose();
	});

	it('disposes only already-loaded providers without triggering dynamic imports', async () => {
		const ollamaDispose = vi.fn();
		const onnxLoader = vi.fn();
		const byokLoader = vi.fn();
		const ollamaLoader = vi.fn().mockResolvedValue({
			id: 'ollama' as const,
			label: 'Ollama (Local)',
			recognize: vi.fn().mockResolvedValue({
				latex: 'a^2',
				rawText: 'a^2',
				providerId: 'ollama' as const,
				durationMs: 2
			}),
			dispose: ollamaDispose
		});

		const ctx = new OcrContext({
			providerLoaders: {
				'onnx-worker': onnxLoader,
				ollama: ollamaLoader,
				byok: byokLoader
			}
		});

		ctx.settings.setProviderId('ollama');
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(ollamaLoader).not.toHaveBeenCalled();

		await ctx.runtime.recognize(dummyInput, null);
		expect(ollamaLoader).toHaveBeenCalledTimes(1);

		ctx.settings.setProviderId('byok');
		expect(ollamaDispose).toHaveBeenCalledTimes(1);
		expect(byokLoader).not.toHaveBeenCalled();

		await ctx.runtime.flushCache();
		expect(ollamaDispose).toHaveBeenCalledTimes(2);
		await ctx.runtime.resetAll();
		expect(ollamaDispose).toHaveBeenCalledTimes(3);
		ctx.runtime.dispose();
		expect(ollamaDispose).toHaveBeenCalledTimes(4);

		expect(onnxLoader).not.toHaveBeenCalled();
		expect(byokLoader).not.toHaveBeenCalled();
		ctx.dispose();
	});

	it('emits an error toast when Cache API is unavailable and status toasts otherwise', async () => {
		resetToast();
		Object.defineProperty(globalThis, 'caches', {
			value: undefined,
			configurable: true,
			writable: true
		});

		const ctx = new OcrContext();
		await ctx.runtime.flushCache();
		expect(toastStore.message).toBe('Cache API unavailable on this origin');
		expect(toastStore.tone).toBe('error');

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockResolvedValue([]),
				open: vi.fn(),
				delete: vi.fn()
			},
			configurable: true,
			writable: true
		});

		await ctx.runtime.flushCache();
		expect(toastStore.message).toBe('Model cache is already empty');
		expect(toastStore.tone).toBe('status');

		await ctx.runtime.resetAll();
		expect(toastStore.message).toBe('Cleared all saved browser data');
		expect(toastStore.tone).toBe('status');
		resetToast();
		ctx.dispose();
	});
});
