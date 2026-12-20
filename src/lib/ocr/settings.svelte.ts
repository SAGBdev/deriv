import { SvelteSet } from 'svelte/reactivity';
import { createByokOcrProvider, DEFAULT_BYOK_MODELS, type ByokVendor } from '#lib/ocr/byok.ts';
import type { ModelCacheEntry } from '#lib/ocr/cache.ts';
import { formatFlushCacheToast, OnnxModelCacheStore } from '#lib/ocr/cache-store.svelte.ts';
import { createMockOcrProvider } from '#lib/ocr/mock.ts';
import { createOllamaOcrProvider } from '#lib/ocr/ollama.ts';
import { createOnnxOcrProvider, ONNX_MODEL_PRESETS, type WorkerLike } from '#lib/ocr/onnx.ts';
import * as modelSelection from '#lib/ocr/selection.ts';
import {
	createDefaultOcrSettings,
	OcrSettingsRepository,
	type StoredOcrSettings
} from '#lib/ocr/settings-repository.ts';
import type * as ocr from '#lib/ocr/types.ts';
import { ToastStore } from '#lib/ui/toast.svelte.ts';

export { parseModelSelection, serializeModelSelection } from '#lib/ocr/selection.ts';
export type { ActiveModelCacheState, ActiveOnnxCacheStatus } from '#lib/ocr/cache-store.svelte.ts';

export interface OcrSettingsStoreOptions {
	workerFactory?: () => WorkerLike;
	allowMockProvider?: boolean;
	repository?: OcrSettingsRepository;
}

export class OcrSettingsStore {
	readonly allowMockProvider: boolean;
	activeProviderId = $state<ocr.OcrProviderId>('onnx-worker');
	onnxPresetId = $state<string>(ONNX_MODEL_PRESETS[0].id);
	ollamaUrl = $state<string>('');
	ollamaModel = $state<string>('');
	byokVendor = $state<ByokVendor>('gemini');
	byokApiKey = $state<string>('');
	byokModel = $state<string>(DEFAULT_BYOK_MODELS.gemini);

	private readonly repository: OcrSettingsRepository;
	private readonly cache = new OnnxModelCacheStore();
	private readonly toast = new ToastStore();
	private readonly activeRecognitions = new SvelteSet<AbortController>();
	readonly providers: Record<ocr.OcrProviderId, ocr.OcrProvider>;

	get cacheToast(): string | null {
		return this.toast.message;
	}
	get cacheSupported(): boolean {
		return this.cache.cacheSupported;
	}
	get cacheChecked(): boolean {
		return this.cache.cacheChecked;
	}
	get modelCacheEntries(): Record<string, ModelCacheEntry> {
		return this.cache.modelCacheEntries;
	}
	get cachedModelCount(): number {
		return this.cache.cachedModelCount;
	}
	get totalCachedBytes(): number {
		return this.cache.totalCachedBytes;
	}

	readonly selectedOnnxPreset = $derived(
		ONNX_MODEL_PRESETS.find((p) => p.id === this.onnxPresetId) ?? ONNX_MODEL_PRESETS[0]
	);
	readonly activeModelSelection = $derived(
		modelSelection.createModelSelection(this.activeProviderId, this.onnxPresetId)
	);
	readonly activeProvider = $derived.by(() => this.providers[this.activeProviderId]);
	readonly activeOnnxCacheStatus = $derived(
		this.cache.getActiveOnnxCacheStatus(this.activeModelSelection, this.selectedOnnxPreset)
	);
	readonly activeModelCacheState = $derived(
		this.cache.getActiveModelCacheState(this.activeModelSelection, this.selectedOnnxPreset)
	);
	readonly activeModelSummary = $derived(
		modelSelection.formatActiveModelSummary(this.activeProviderId, this)
	);
	readonly modelOptions = $derived<ocr.OcrModelOption[]>(modelSelection.buildModelOptions(this));

	constructor(options: OcrSettingsStoreOptions = {}) {
		this.allowMockProvider = options.allowMockProvider ?? import.meta.env.DEV;
		this.repository = options.repository ?? new OcrSettingsRepository();
		this.applySettings(this.repository.load(this.allowMockProvider));
		this.providers = {
			'onnx-worker': createOnnxOcrProvider({
				getPreset: () => this.selectedOnnxPreset,
				workerFactory: options.workerFactory
			}),
			ollama: createOllamaOcrProvider(() => ({ baseUrl: this.ollamaUrl, model: this.ollamaModel })),
			byok: createByokOcrProvider(() => ({
				vendor: this.byokVendor,
				apiKey: this.byokApiKey,
				model: this.byokModel
			})),
			mock: createMockOcrProvider()
		};
	}

	private applySettings(s: StoredOcrSettings): void {
		this.activeProviderId = s.providerId;
		this.onnxPresetId = s.onnxPresetId;
		this.ollamaUrl = s.ollamaUrl;
		this.ollamaModel = s.ollamaModel;
		this.byokVendor = s.byokVendor;
		this.byokApiKey = s.byokApiKey;
		this.byokModel = s.byokModel;
	}

	private update(mutate: () => void): void {
		mutate();
		this.persist();
	}

	isPresetCached = (presetId: string): boolean => this.cache.isPresetCached(presetId);
	getPresetCacheEntry = (presetId: string): ModelCacheEntry | null =>
		this.cache.getPresetCacheEntry(presetId);
	refreshCacheStatus = (options?: { force?: boolean }): Promise<void> =>
		this.cache.refreshCacheStatus(options);
	getSelectionLabel = (override: ocr.OcrModelSelection | null): string =>
		override ? modelSelection.formatModelSelectionLabel(override, this) : this.activeModelSummary;

	persist(): void {
		this.repository.save({
			providerId: this.activeProviderId,
			onnxPresetId: this.onnxPresetId,
			ollamaUrl: this.ollamaUrl,
			ollamaModel: this.ollamaModel,
			byokVendor: this.byokVendor,
			byokApiKey: this.byokApiKey,
			byokModel: this.byokModel
		});
	}

	setProviderId(id: ocr.OcrProviderId): void {
		if (!this.allowMockProvider && id === 'mock') return;
		const previousId = this.activeProviderId;
		this.update(() => (this.activeProviderId = id));
		if (previousId !== id) this.providers[previousId].dispose?.();
	}

	setOnnxPresetId = (id: string): void => this.update(() => (this.onnxPresetId = id));
	setOllamaUrl = (url: string): void => this.update(() => (this.ollamaUrl = url));
	setOllamaModel = (model: string): void => this.update(() => (this.ollamaModel = model));
	setByokVendor = (vendor: ByokVendor): void =>
		this.update(() => {
			this.byokVendor = vendor;
			this.byokModel = DEFAULT_BYOK_MODELS[vendor];
		});
	setByokApiKey = (key: string): void => this.update(() => (this.byokApiKey = key));
	setByokModel = (model: string): void => this.update(() => (this.byokModel = model));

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

		const selection = override ?? this.activeModelSelection;
		try {
			const result = await this.providers[selection.providerId].recognize(input, {
				...options,
				signal: ac.signal,
				selection
			});
			this.cache.refreshIfUncached(selection);
			return result;
		} finally {
			callerSignal?.removeEventListener('abort', onCallerAbort);
			this.activeRecognitions.delete(ac);
		}
	}

	dispose(): void {
		for (const ac of [...this.activeRecognitions]) ac.abort();
		this.activeRecognitions.clear();
		for (const provider of Object.values(this.providers)) provider.dispose?.();
		this.toast.dispose();
	}

	async flushCache(): Promise<void> {
		for (const provider of Object.values(this.providers)) provider.dispose?.();
		this.toast.show(formatFlushCacheToast(await this.cache.flushCache()));
	}

	async resetAll(): Promise<void> {
		for (const provider of Object.values(this.providers)) provider.dispose?.();
		await this.cache.flushCache();
		this.applySettings(createDefaultOcrSettings());
		this.repository.clear();
		this.toast.show('Cleared all saved browser data');
	}
}

let sharedStore: OcrSettingsStore | null = null;
let sharedCleanup: (() => void) | null = null;

export function getSharedOcrSettingsStore(options?: OcrSettingsStoreOptions): OcrSettingsStore {
	if (!sharedStore) {
		let created: OcrSettingsStore | null = null;
		sharedCleanup = $effect.root(() => {
			created = new OcrSettingsStore(options);
		});
		sharedStore = created ?? new OcrSettingsStore(options);
	}
	return sharedStore;
}

export function resetSharedOcrSettingsStore(): void {
	sharedStore?.dispose();
	sharedStore = null;
	sharedCleanup?.();
	sharedCleanup = null;
}
