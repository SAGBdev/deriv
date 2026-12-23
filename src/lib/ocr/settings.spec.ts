import { afterEach, describe, expect, it, vi } from 'vitest';
import { ONNX_MODEL_PRESETS, type WorkerLike } from './onnx';
import type { OnnxWorkerRequest, OnnxWorkerResponse } from './onnx.worker';
import {
	getSharedOcrSettingsStore,
	OcrSettingsStore,
	parseModelSelection,
	resetSharedOcrSettingsStore,
	serializeModelSelection
} from './settings.svelte';

class FakeWorker implements WorkerLike {
	private messageListeners = new Set<(event: MessageEvent<OnnxWorkerResponse>) => void>();
	private errorListeners = new Set<(event: ErrorEvent) => void>();
	public posted: OnnxWorkerRequest[] = [];
	public terminated = false;

	postMessage(message: OnnxWorkerRequest): void {
		this.posted.push(message);
	}

	addEventListener(
		type: 'message',
		listener: (event: MessageEvent<OnnxWorkerResponse>) => void
	): void;
	addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	addEventListener(type: 'message' | 'error', listener: never): void {
		if (type === 'message') {
			this.messageListeners.add(listener);
		} else {
			this.errorListeners.add(listener);
		}
	}

	removeEventListener(
		type: 'message',
		listener: (event: MessageEvent<OnnxWorkerResponse>) => void
	): void;
	removeEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	removeEventListener(type: 'message' | 'error', listener: never): void {
		if (type === 'message') {
			this.messageListeners.delete(listener);
		} else {
			this.errorListeners.delete(listener);
		}
	}

	emitMessage(data: OnnxWorkerResponse): void {
		const event = { data } as MessageEvent<OnnxWorkerResponse>;
		for (const listener of this.messageListeners) {
			listener(event);
		}
	}

	terminate(): void {
		this.terminated = true;
	}
}

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	width: 100,
	height: 40
};

describe('model selection serialization', () => {
	it('serializes and parses null (global default)', () => {
		expect(serializeModelSelection(null)).toBe('');
		expect(parseModelSelection('')).toBeNull();
	});

	it('serializes and parses ONNX preset selections', () => {
		const presetId = ONNX_MODEL_PRESETS[1].id;
		const serialized = serializeModelSelection({
			providerId: 'onnx-worker',
			onnxPresetId: presetId
		});
		expect(serialized).toBe(`onnx-worker:${presetId}`);
		expect(parseModelSelection(serialized)).toEqual({
			providerId: 'onnx-worker',
			onnxPresetId: presetId
		});
		expect(parseModelSelection('onnx-worker:non-existent')).toBeNull();
	});

	it('serializes and parses non-ONNX providers', () => {
		expect(parseModelSelection(serializeModelSelection({ providerId: 'ollama' }))).toEqual({
			providerId: 'ollama'
		});
		expect(parseModelSelection(serializeModelSelection({ providerId: 'byok' }))).toEqual({
			providerId: 'byok'
		});
		expect(parseModelSelection(serializeModelSelection({ providerId: 'mock' }))).toEqual({
			providerId: 'mock'
		});
		expect(parseModelSelection('invalid')).toBeNull();
	});
});

describe('OcrSettingsStore per-capture options', () => {
	const originalCaches = globalThis.caches;

	afterEach(() => {
		Object.defineProperty(globalThis, 'caches', {
			value: originalCaches,
			configurable: true,
			writable: true
		});
	});

	it('includes (no key) hint for BYOK when API key is empty and removes it once set', () => {
		const store = new OcrSettingsStore();
		const byokBefore = store.modelOptions.find((o) => o.value === 'byok');
		expect(byokBefore?.label).toContain('(no key)');

		store.setByokApiKey('test-key');
		const byokAfter = store.modelOptions.find((o) => o.value === 'byok');
		expect(byokAfter?.label).not.toContain('(no key)');
	});

	it('resolves selection labels independently from global activeProviderId', () => {
		const store = new OcrSettingsStore();
		store.setProviderId('mock');
		expect(store.getSelectionLabel(null)).toBe('Mock OCR');
		expect(
			store.getSelectionLabel({
				providerId: 'onnx-worker',
				onnxPresetId: ONNX_MODEL_PRESETS[0].id
			})
		).toBe(ONNX_MODEL_PRESETS[0].label);
	});

	it('updates reactive cache state and dropdown labels when a preset is cached and cleared', async () => {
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

		const store = new OcrSettingsStore();
		await store.refreshCacheStatus();

		expect(store.cachedModelCount).toBe(1);
		expect(store.activeModelCacheState).toBe('cached');
		expect(store.isPresetCached(preset.id)).toBe(true);
		const cachedOption = store.modelOptions.find((opt) => opt.value === `onnx-worker:${preset.id}`);
		expect(cachedOption?.label).toContain('Cached');

		await store.flushCache();
		expect(store.cachedModelCount).toBe(0);
		expect(store.activeModelCacheState).toBe('uncached');
		const uncachedOption = store.modelOptions.find(
			(opt) => opt.value === `onnx-worker:${preset.id}`
		);
		expect(uncachedOption?.label).toBe(preset.label);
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

		const store = new OcrSettingsStore();
		// Constructor already kicked off one refreshCacheStatus()
		const p1 = store.refreshCacheStatus();
		const p2 = store.refreshCacheStatus();
		const p3 = store.refreshCacheStatus();

		expect(keysMock).toHaveBeenCalledTimes(1);
		expect(p1).toBe(p2);
		expect(p2).toBe(p3);

		resolveKeys([]);
		await Promise.all([p1, p2, p3]);
		expect(store.cacheChecked).toBe(true);

		// A subsequent refresh after completion starts a fresh scan
		keysMock.mockResolvedValueOnce([]);
		await store.refreshCacheStatus();
		expect(keysMock).toHaveBeenCalledTimes(2);
	});

	it('skips post-OCR refreshCacheStatus when the used ONNX preset is already marked cached', async () => {
		const preset = ONNX_MODEL_PRESETS[0];
		let isModelInCache = true;

		const keysMock = vi.fn().mockImplementation(() => {
			return Promise.resolve(isModelInCache ? ['transformers-cache'] : []);
		});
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
		const store = new OcrSettingsStore({ workerFactory: () => worker });
		await store.refreshCacheStatus();

		expect(store.isPresetCached(preset.id)).toBe(true);
		const scansBefore = keysMock.mock.calls.length;

		// Run ONNX OCR on the already-cached preset -> should NOT scan CacheStorage again
		const promise1 = store.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(worker.posted).toHaveLength(1);
		});
		const req1 = worker.posted[0];
		expect(req1.type).toBe('recognize');
		worker.emitMessage({ type: 'result', id: req1.id, rawText: 'x^2', device: 'wasm' });
		await promise1;

		await Promise.resolve();
		expect(keysMock).toHaveBeenCalledTimes(scansBefore);

		// Run ONNX OCR on a different uncached preset -> SHOULD trigger a cache refresh
		const secondPreset = ONNX_MODEL_PRESETS[1];
		expect(store.isPresetCached(secondPreset.id)).toBe(false);
		const promise2 = store.recognize(dummyInput, {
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
		isModelInCache = false;
		store.dispose();
	});

	it('disposes the ONNX worker and cancels in-flight recognition jobs on dispose() and provider switch', async () => {
		const workers: FakeWorker[] = [];
		const store = new OcrSettingsStore({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});

		// Start an ONNX recognition job
		const inFlight = store.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(1);
		});
		expect(workers[0].terminated).toBe(false);

		// Switching away from onnx-worker terminates the worker and rejects pending ONNX jobs
		store.setProviderId('mock');
		expect(workers[0].terminated).toBe(true);
		await expect(inFlight).rejects.toThrow(/disposed/i);

		// Switching back to onnx-worker lazily spawns a fresh worker on next recognize()
		store.setProviderId('onnx-worker');
		const inFlight2 = store.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(2);
		});
		expect(workers[1].terminated).toBe(false);

		// Calling store.dispose() cancels in-flight recognition and terminates the worker
		store.dispose();
		expect(workers[1].terminated).toBe(true);
		await expect(inFlight2).rejects.toThrow();
	});

	it('shares a single store instance via getSharedOcrSettingsStore and resets on resetSharedOcrSettingsStore', async () => {
		resetSharedOcrSettingsStore();
		const workers: FakeWorker[] = [];
		const a = getSharedOcrSettingsStore({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});
		const b = getSharedOcrSettingsStore();
		expect(a).toBe(b);

		const pending = a.recognize(dummyInput, null);
		await vi.waitFor(() => {
			expect(workers).toHaveLength(1);
		});

		resetSharedOcrSettingsStore();
		expect(workers[0].terminated).toBe(true);
		void pending.catch(() => {});

		const c = getSharedOcrSettingsStore();
		expect(c).not.toBe(a);
		resetSharedOcrSettingsStore();
	});

	it('hides Mock OCR and falls back to onnx-worker when allowMockProvider is false', () => {
		const storage = new Map<string, string>();
		storage.set('deriv:ocr-settings:v1', JSON.stringify({ providerId: 'mock' }));
		const originalLocalStorage = globalThis.localStorage;
		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, val: string) => storage.set(key, val),
				removeItem: (key: string) => storage.delete(key)
			},
			configurable: true,
			writable: true
		});

		try {
			const store = new OcrSettingsStore({ allowMockProvider: false });
			expect(store.activeProviderId).toBe('onnx-worker');
			expect(store.modelOptions.some((o) => o.value === 'mock')).toBe(false);

			store.setProviderId('mock');
			expect(store.activeProviderId).toBe('onnx-worker');
		} finally {
			Object.defineProperty(globalThis, 'localStorage', {
				value: originalLocalStorage,
				configurable: true,
				writable: true
			});
		}
	});
});

describe('OcrSettingsStore lazy provider loading', () => {
	it('loads only the requested provider on recognize(), caches it, and keeps activeProviderLabel synchronous', async () => {
		const mockRecognize = vi.fn().mockResolvedValue({
			latex: 'x + 1',
			rawText: 'x + 1',
			providerId: 'mock' as const,
			durationMs: 1
		});
		const onnxLoader = vi.fn();
		const ollamaLoader = vi.fn();
		const byokLoader = vi.fn();
		const mockLoader = vi.fn().mockResolvedValue({
			id: 'mock' as const,
			label: 'Mock OCR',
			recognize: mockRecognize
		});

		const store = new OcrSettingsStore({
			allowMockProvider: true,
			providerLoaders: {
				'onnx-worker': onnxLoader,
				ollama: ollamaLoader,
				byok: byokLoader,
				mock: mockLoader
			}
		});

		expect(store.activeProviderLabel).toBe('In-Browser ONNX');
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(ollamaLoader).not.toHaveBeenCalled();
		expect(byokLoader).not.toHaveBeenCalled();
		expect(mockLoader).not.toHaveBeenCalled();

		store.setProviderId('mock');
		expect(store.activeProviderLabel).toBe('Mock OCR');
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(mockLoader).not.toHaveBeenCalled();

		const first = await store.recognize(dummyInput, null);
		const second = await store.recognize(dummyInput, null);

		expect(first.latex).toBe('x + 1');
		expect(second.latex).toBe('x + 1');
		expect(mockLoader).toHaveBeenCalledTimes(1);
		expect(mockRecognize).toHaveBeenCalledTimes(2);
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(ollamaLoader).not.toHaveBeenCalled();
		expect(byokLoader).not.toHaveBeenCalled();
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

		const store = new OcrSettingsStore({
			providerLoaders: {
				ollama: ollamaLoader
			}
		});

		const ac = new AbortController();
		const pending = store.recognize(dummyInput, { providerId: 'ollama' }, { signal: ac.signal });
		expect(ollamaLoader).toHaveBeenCalledTimes(1);

		ac.abort();
		await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

		// Even after the dynamic import eventually resolves, recognize() must not be invoked
		resolveProvider({
			id: 'ollama',
			label: 'Ollama (Local)',
			recognize: recognizeSpy
		});
		await Promise.resolve();
		expect(recognizeSpy).not.toHaveBeenCalled();
	});

	it('disposes only already-loaded providers without triggering dynamic imports', async () => {
		const ollamaDispose = vi.fn();
		const onnxLoader = vi.fn();
		const byokLoader = vi.fn();
		const mockLoader = vi.fn();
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

		const store = new OcrSettingsStore({
			allowMockProvider: true,
			providerLoaders: {
				'onnx-worker': onnxLoader,
				ollama: ollamaLoader,
				byok: byokLoader,
				mock: mockLoader
			}
		});

		// Switching providers before any recognize() does not load anything
		store.setProviderId('ollama');
		expect(onnxLoader).not.toHaveBeenCalled();
		expect(ollamaLoader).not.toHaveBeenCalled();

		// Load only ollama via recognize()
		await store.recognize(dummyInput, null);
		expect(ollamaLoader).toHaveBeenCalledTimes(1);

		// Switching away disposes ollama without loading byok
		store.setProviderId('byok');
		expect(ollamaDispose).toHaveBeenCalledTimes(1);
		expect(byokLoader).not.toHaveBeenCalled();

		// flushCache(), resetAll(), and dispose() only touch loaded providers
		await store.flushCache();
		expect(ollamaDispose).toHaveBeenCalledTimes(2);
		await store.resetAll();
		expect(ollamaDispose).toHaveBeenCalledTimes(3);
		store.dispose();
		expect(ollamaDispose).toHaveBeenCalledTimes(4);

		expect(onnxLoader).not.toHaveBeenCalled();
		expect(byokLoader).not.toHaveBeenCalled();
		expect(mockLoader).not.toHaveBeenCalled();
	});
});
