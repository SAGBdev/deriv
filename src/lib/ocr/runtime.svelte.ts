import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import {
	formatFlushCacheToast,
	OnnxModelCacheStore,
	type ActiveModelCacheState,
	type ActiveOnnxCacheStatus
} from '#lib/ocr/cache-store.svelte.ts';
import type { WorkerLike } from '#lib/ocr/onnx.ts';
import { buildModelOptions } from '#lib/ocr/selection.ts';
import type { OcrSettingsRepository } from '#lib/ocr/settings-repository.ts';
import { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
import type * as ocr from '#lib/ocr/types.ts';
import { toastStore } from '#lib/ui/toast.svelte.ts';

export type OcrProviderLoader = () => Promise<ocr.OcrProvider>;

export interface OcrProviderFactoryContext {
	readonly settings: OcrSettingsStore;
	readonly workerFactory?: () => WorkerLike;
}

const DEFAULT_PROVIDER_FACTORIES: Readonly<
	Record<ocr.OcrProviderId, (ctx: OcrProviderFactoryContext) => Promise<ocr.OcrProvider>>
> = {
	'onnx-worker': async ({ settings, workerFactory }) => {
		const { createOnnxOcrProvider } = await import('#lib/ocr/onnx.ts');
		return createOnnxOcrProvider({
			getPreset: () => settings.selectedOnnxPreset,
			getDevicePreference: () => settings.onnxDevicePreference,
			workerFactory
		});
	},
	ollama: async ({ settings }) => {
		const { createOllamaOcrProvider } = await import('#lib/ocr/ollama.ts');
		return createOllamaOcrProvider(() => ({
			baseUrl: settings.ollamaUrl,
			model: settings.ollamaModel
		}));
	},
	byok: async ({ settings }) => {
		const { createByokOcrProvider } = await import('#lib/ocr/byok.ts');
		return createByokOcrProvider(() => ({
			vendor: settings.byokVendor,
			apiKey: settings.byokApiKey,
			model: settings.byokModel
		}));
	}
};

export interface OcrRuntimeOptions {
	settings: OcrSettingsStore;
	cache: OnnxModelCacheStore;
	workerFactory?: () => WorkerLike;
	providerLoaders?: Partial<Record<ocr.OcrProviderId, OcrProviderLoader>>;
}

export class OcrRuntime {
	private readonly settings: OcrSettingsStore;
	private readonly cache: OnnxModelCacheStore;
	private readonly workerFactory?: () => WorkerLike;
	private readonly providerLoaders?: Partial<Record<ocr.OcrProviderId, OcrProviderLoader>>;
	private readonly activeRecognitions = new SvelteSet<AbortController>();
	private readonly activeCountsByProvider = new SvelteMap<ocr.OcrProviderId, number>();
	private readonly pendingDisposal = new SvelteSet<ocr.OcrProviderId>();
	private readonly loadedProviders: Partial<Record<ocr.OcrProviderId, ocr.OcrProvider>> = {};
	private readonly providerLoadPromises: Partial<
		Record<ocr.OcrProviderId, Promise<ocr.OcrProvider>>
	> = {};
	private readonly unsubscribeProviderChange: () => void;

	constructor(options: OcrRuntimeOptions) {
		this.settings = options.settings;
		this.cache = options.cache;
		this.workerFactory = options.workerFactory;
		this.providerLoaders = options.providerLoaders;
		this.unsubscribeProviderChange = this.settings.onProviderChange((previousId, nextId) => {
			this.handleProviderChange(previousId, nextId);
		});
	}

	private handleProviderChange(previousId: ocr.OcrProviderId, nextId: ocr.OcrProviderId): void {
		this.pendingDisposal.delete(nextId);
		if (previousId === nextId) return;

		if ((this.activeCountsByProvider.get(previousId) ?? 0) > 0) {
			this.pendingDisposal.add(previousId);
		} else {
			this.loadedProviders[previousId]?.dispose?.();
		}
	}

	private loadProvider(id: ocr.OcrProviderId): Promise<ocr.OcrProvider> {
		const existing = this.loadedProviders[id];
		if (existing) return Promise.resolve(existing);

		const pending = this.providerLoadPromises[id];
		if (pending) return pending;

		const customLoader = this.providerLoaders?.[id];
		const loader: OcrProviderLoader =
			customLoader ??
			(() =>
				DEFAULT_PROVIDER_FACTORIES[id]({
					settings: this.settings,
					workerFactory: this.workerFactory
				}));

		const loadPromise = loader()
			.then((provider) => {
				this.loadedProviders[id] = provider;
				return provider;
			})
			.catch((err: unknown) => {
				delete this.providerLoadPromises[id];
				throw err;
			});

		this.providerLoadPromises[id] = loadPromise;
		return loadPromise;
	}

	private loadProviderWithSignal(
		id: ocr.OcrProviderId,
		signal: AbortSignal
	): Promise<ocr.OcrProvider> {
		const existing = this.loadedProviders[id];
		if (existing) return Promise.resolve(existing);
		if (signal.aborted) return Promise.reject(new DOMException('OCR aborted', 'AbortError'));

		return new Promise<ocr.OcrProvider>((resolve, reject) => {
			const onAbort = () => {
				reject(new DOMException('OCR aborted', 'AbortError'));
			};
			signal.addEventListener('abort', onAbort, { once: true });

			this.loadProvider(id).then(
				(provider) => {
					signal.removeEventListener('abort', onAbort);
					if (signal.aborted) {
						reject(new DOMException('OCR aborted', 'AbortError'));
						return;
					}
					resolve(provider);
				},
				(err: unknown) => {
					signal.removeEventListener('abort', onAbort);
					if (signal.aborted) {
						reject(new DOMException('OCR aborted', 'AbortError'));
						return;
					}
					reject(err instanceof Error ? err : new Error(String(err)));
				}
			);
		});
	}

	private disposeLoadedProviders(): void {
		for (const provider of Object.values(this.loadedProviders)) {
			provider?.dispose?.();
		}
	}

	async recognize(
		input: ocr.OcrInput,
		override: ocr.OcrModelSelection | null,
		options?: ocr.OcrRecognizeOptions
	): Promise<ocr.OcrResult> {
		const callerSignal = options?.signal;
		if (callerSignal?.aborted) throw new DOMException('OCR aborted', 'AbortError');
		const ac = new AbortController();
		const onCallerAbort = () => ac.abort();
		callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
		this.activeRecognitions.add(ac);

		const selection = override ?? this.settings.activeModelSelection;
		const providerId = selection.providerId;
		this.activeCountsByProvider.set(
			providerId,
			(this.activeCountsByProvider.get(providerId) ?? 0) + 1
		);

		try {
			const provider =
				this.loadedProviders[providerId] ??
				(await this.loadProviderWithSignal(providerId, ac.signal));
			if (ac.signal.aborted) throw new DOMException('OCR aborted', 'AbortError');
			const result = await provider.recognize(input, {
				...options,
				signal: ac.signal,
				selection
			});
			this.cache.refreshIfUncached(selection);
			return result;
		} finally {
			callerSignal?.removeEventListener('abort', onCallerAbort);
			this.activeRecognitions.delete(ac);
			const remaining = (this.activeCountsByProvider.get(providerId) ?? 1) - 1;
			if (remaining <= 0) {
				this.activeCountsByProvider.delete(providerId);
				if (
					this.pendingDisposal.delete(providerId) &&
					providerId !== this.settings.activeProviderId
				) {
					this.loadedProviders[providerId]?.dispose?.();
				}
			} else {
				this.activeCountsByProvider.set(providerId, remaining);
			}
		}
	}

	dispose(): void {
		for (const ac of [...this.activeRecognitions]) ac.abort();
		this.activeRecognitions.clear();
		this.pendingDisposal.clear();
		this.disposeLoadedProviders();
	}

	destroy(): void {
		this.unsubscribeProviderChange();
		this.dispose();
	}

	async flushCache(): Promise<void> {
		this.dispose();
		const toast = formatFlushCacheToast(await this.cache.flushCache());
		toastStore.show(toast.message, { tone: toast.tone });
	}

	async resetAll(): Promise<void> {
		this.dispose();
		await this.cache.flushCache();
		this.settings.resetSettings();
		toastStore.show('Cleared all saved browser data', { tone: 'status' });
	}
}

export interface OcrContextOptions {
	workerFactory?: () => WorkerLike;
	repository?: OcrSettingsRepository;
	providerLoaders?: Partial<Record<ocr.OcrProviderId, OcrProviderLoader>>;
}

export class OcrContext {
	readonly settings: OcrSettingsStore;
	readonly cache: OnnxModelCacheStore;
	readonly runtime: OcrRuntime;

	readonly activeOnnxCacheStatus = $derived.by<ActiveOnnxCacheStatus | null>(() =>
		this.cache.getActiveOnnxCacheStatus(
			this.settings.activeModelSelection,
			this.settings.selectedOnnxPreset
		)
	);
	readonly activeModelCacheState = $derived.by<ActiveModelCacheState>(() =>
		this.cache.getActiveModelCacheState(
			this.settings.activeModelSelection,
			this.settings.selectedOnnxPreset
		)
	);
	readonly modelOptions = $derived.by<ocr.OcrModelOption[]>(() =>
		buildModelOptions({
			ollamaModel: this.settings.ollamaModel,
			byokVendor: this.settings.byokVendor,
			byokModel: this.settings.byokModel,
			byokApiKey: this.settings.byokApiKey,
			modelCacheEntries: this.cache.modelCacheEntries
		})
	);

	constructor(options: OcrContextOptions = {}) {
		this.settings = new OcrSettingsStore({ repository: options.repository });
		this.cache = new OnnxModelCacheStore();
		this.runtime = new OcrRuntime({
			settings: this.settings,
			cache: this.cache,
			workerFactory: options.workerFactory,
			providerLoaders: options.providerLoaders
		});
	}

	dispose(): void {
		this.runtime.destroy();
	}
}

let sharedContext: OcrContext | null = null;
let sharedCleanup: (() => void) | null = null;

export function getSharedOcrContext(options?: OcrContextOptions): OcrContext {
	if (!sharedContext) {
		let created: OcrContext | null = null;
		sharedCleanup = $effect.root(() => {
			created = new OcrContext(options);
		});
		sharedContext = created ?? new OcrContext(options);
	}
	return sharedContext;
}

export function resetSharedOcrContext(): void {
	sharedContext?.dispose();
	sharedContext = null;
	sharedCleanup?.();
	sharedCleanup = null;
}
