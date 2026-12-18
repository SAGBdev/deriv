import { SvelteSet } from 'svelte/reactivity';
import { createByokOcrProvider, DEFAULT_BYOK_MODELS, type ByokVendor } from '#lib/ocr/byok.ts';
import { clearModelCaches, inspectModelCaches, type ModelCacheEntry } from '#lib/ocr/cache.ts';
import { createMockOcrProvider } from '#lib/ocr/mock.ts';
import {
	createOllamaOcrProvider,
	DEFAULT_OLLAMA_MODEL,
	DEFAULT_OLLAMA_URL
} from '#lib/ocr/ollama.ts';
import {
	createOnnxOcrProvider,
	ONNX_MODEL_PRESETS,
	type OnnxOcrProvider,
	type WorkerLike
} from '#lib/ocr/onnx.ts';
import type {
	OcrInput,
	OcrModelOption,
	OcrModelSelection,
	OcrProvider,
	OcrProviderId,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';

export interface ActiveOnnxCacheStatus {
	presetId: string;
	name: string;
	sizeHint: string;
	cached: boolean;
	bytes: number;
	checked: boolean;
	supported: boolean;
}

export type ActiveModelCacheState = 'cached' | 'uncached' | null;

export function serializeModelSelection(selection: OcrModelSelection | null): string {
	if (!selection) return '';
	if (selection.providerId === 'onnx-worker') {
		return `onnx-worker:${selection.onnxPresetId}`;
	}
	return selection.providerId;
}

export function parseModelSelection(value: string): OcrModelSelection | null {
	if (!value) return null;
	if (value.startsWith('onnx-worker:')) {
		const onnxPresetId = value.slice('onnx-worker:'.length);
		if (ONNX_MODEL_PRESETS.some((p) => p.id === onnxPresetId)) {
			return { providerId: 'onnx-worker', onnxPresetId };
		}
		return null;
	}
	if (value === 'ollama' || value === 'byok' || value === 'mock') {
		return { providerId: value };
	}
	return null;
}

const SETTINGS_STORAGE_KEY = 'deriv:ocr-settings:v1';

interface StoredOcrSettings {
	providerId: OcrProviderId;
	onnxPresetId: string;
	ollamaUrl: string;
	ollamaModel: string;
	byokVendor: ByokVendor;
	byokApiKey: string;
	byokModel: string;
}

function loadStoredSettings(): Partial<StoredOcrSettings> {
	if (typeof localStorage === 'undefined') return {};
	try {
		const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
		return raw ? (JSON.parse(raw) as Partial<StoredOcrSettings>) : {};
	} catch {
		return {};
	}
}

function createEmptyCacheEntries(): Record<string, ModelCacheEntry> {
	const entries: Record<string, ModelCacheEntry> = {};
	for (const preset of ONNX_MODEL_PRESETS) {
		entries[preset.id] = { cached: false, bytes: 0, fileCount: 0 };
	}
	return entries;
}

export interface OcrSettingsStoreOptions {
	workerFactory?: () => WorkerLike;
	allowMockProvider?: boolean;
}

export class OcrSettingsStore {
	readonly allowMockProvider: boolean;
	activeProviderId = $state<OcrProviderId>('onnx-worker');
	onnxPresetId = $state<string>(ONNX_MODEL_PRESETS[0].id);
	ollamaUrl = $state<string>(DEFAULT_OLLAMA_URL);
	ollamaModel = $state<string>(DEFAULT_OLLAMA_MODEL);
	byokVendor = $state<ByokVendor>('gemini');
	byokApiKey = $state<string>('');
	byokModel = $state<string>(DEFAULT_BYOK_MODELS.gemini);
	cacheToast = $state<string | null>(null);
	cacheSupported = $state<boolean>(typeof caches !== 'undefined');
	cacheChecked = $state<boolean>(false);
	modelCacheEntries = $state<Record<string, ModelCacheEntry>>(createEmptyCacheEntries());

	readonly selectedOnnxPreset = $derived(
		ONNX_MODEL_PRESETS.find((p) => p.id === this.onnxPresetId) ?? ONNX_MODEL_PRESETS[0]
	);

	readonly cachedModelCount = $derived.by(() => {
		let count = 0;
		for (const preset of ONNX_MODEL_PRESETS) {
			if (this.modelCacheEntries[preset.id]?.cached) {
				count += 1;
			}
		}
		return count;
	});

	readonly totalCachedBytes = $derived.by(() => {
		let total = 0;
		for (const preset of ONNX_MODEL_PRESETS) {
			const entry = this.modelCacheEntries[preset.id];
			if (entry?.cached) {
				total += entry.bytes;
			}
		}
		return total;
	});

	readonly activeOnnxCacheStatus = $derived.by<ActiveOnnxCacheStatus | null>(() => {
		if (this.activeProviderId !== 'onnx-worker') return null;
		const preset = this.selectedOnnxPreset;
		const entry = this.modelCacheEntries[preset.id];
		return {
			presetId: preset.id,
			name: preset.name,
			sizeHint: preset.sizeHint,
			cached: entry?.cached ?? false,
			bytes: entry?.bytes ?? 0,
			checked: this.cacheChecked,
			supported: this.cacheSupported
		};
	});

	readonly activeModelCacheState = $derived.by<ActiveModelCacheState>(() => {
		const status = this.activeOnnxCacheStatus;
		if (!status || !status.supported || !status.checked) return null;
		return status.cached ? 'cached' : 'uncached';
	});

	readonly providers: {
		'onnx-worker': OnnxOcrProvider;
		ollama: OcrProvider;
		byok: OcrProvider;
		mock: OcrProvider;
	};

	readonly activeProvider = $derived.by(() => this.providers[this.activeProviderId]);

	readonly activeModelSummary = $derived.by(() => {
		if (this.activeProviderId === 'onnx-worker') return this.selectedOnnxPreset.label;
		if (this.activeProviderId === 'ollama') return this.ollamaModel.trim() || 'Ollama';
		if (this.activeProviderId === 'byok') {
			return this.byokModel.trim() || (this.byokVendor === 'gemini' ? 'Gemini' : 'OpenAI');
		}
		return 'Mock OCR';
	});

	readonly modelOptions = $derived.by<OcrModelOption[]>(() => {
		const onnxOptions: OcrModelOption[] = ONNX_MODEL_PRESETS.map((preset) => {
			const selection: OcrModelSelection = { providerId: 'onnx-worker', onnxPresetId: preset.id };
			const cached = this.modelCacheEntries[preset.id]?.cached ?? false;
			const label = cached ? `${preset.name} · Cached (${preset.tagline})` : preset.label;
			return {
				value: serializeModelSelection(selection),
				label,
				group: 'onnx',
				selection
			};
		});

		const ollamaLabel = this.ollamaModel.trim() ? `Ollama · ${this.ollamaModel.trim()}` : 'Ollama';
		const byokVendorName = this.byokVendor === 'gemini' ? 'Gemini' : 'OpenAI';
		const byokModelName = this.byokModel.trim();
		const byokBase = byokModelName ? `${byokVendorName} · ${byokModelName}` : byokVendorName;
		const byokLabel = this.byokApiKey.trim() ? byokBase : `${byokBase} (no key)`;

		const providerOptions: OcrModelOption[] = [
			{
				value: 'ollama',
				label: ollamaLabel,
				group: 'providers',
				selection: { providerId: 'ollama' }
			},
			{
				value: 'byok',
				label: byokLabel,
				group: 'providers',
				selection: { providerId: 'byok' }
			}
		];

		if (this.allowMockProvider) {
			providerOptions.push({
				value: 'mock',
				label: 'Mock OCR',
				group: 'providers',
				selection: { providerId: 'mock' }
			});
		}

		return [...onnxOptions, ...providerOptions];
	});

	private pendingCacheRefresh: Promise<void> | null = null;
	private cacheRefreshSeq = 0;
	private readonly activeRecognitions = new SvelteSet<AbortController>();
	private toastTimer: ReturnType<typeof setTimeout> | null = null;

	isPresetCached(presetId: string): boolean {
		return this.modelCacheEntries[presetId]?.cached ?? false;
	}

	getPresetCacheEntry(presetId: string): ModelCacheEntry | null {
		return this.modelCacheEntries[presetId] ?? null;
	}

	refreshCacheStatus(options?: { force?: boolean }): Promise<void> {
		if (!options?.force && this.pendingCacheRefresh) {
			return this.pendingCacheRefresh;
		}
		const seq = ++this.cacheRefreshSeq;
		const refreshPromise = inspectModelCaches(ONNX_MODEL_PRESETS)
			.then((snapshot) => {
				if (seq !== this.cacheRefreshSeq) return;
				this.cacheSupported = snapshot.supported;
				this.modelCacheEntries = snapshot.entries;
				this.cacheChecked = true;
			})
			.finally(() => {
				if (this.pendingCacheRefresh === refreshPromise) {
					this.pendingCacheRefresh = null;
				}
			});
		this.pendingCacheRefresh = refreshPromise;
		return refreshPromise;
	}

	getSelectionLabel(override: OcrModelSelection | null): string {
		if (!override) return this.activeModelSummary;
		if (override.providerId === 'onnx-worker') {
			const preset = ONNX_MODEL_PRESETS.find((p) => p.id === override.onnxPresetId);
			return preset ? preset.label : this.selectedOnnxPreset.label;
		}
		if (override.providerId === 'ollama') {
			return this.ollamaModel.trim() ? `Ollama · ${this.ollamaModel.trim()}` : 'Ollama';
		}
		if (override.providerId === 'byok') {
			return this.byokModel.trim() || (this.byokVendor === 'gemini' ? 'Gemini' : 'OpenAI');
		}
		return 'Mock OCR';
	}

	async recognize(
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	): Promise<OcrResult> {
		const callerSignal = options?.signal;
		if (callerSignal?.aborted) {
			throw new DOMException('OCR aborted', 'AbortError');
		}

		const ac = new AbortController();
		const onCallerAbort = () => ac.abort();
		callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
		this.activeRecognitions.add(ac);

		const mergedOptions: OcrRecognizeOptions = {
			...options,
			signal: ac.signal
		};

		let result: OcrResult;
		const effectiveProviderId = override ? override.providerId : this.activeProviderId;
		let usedOnnxPresetId: string | null = null;

		try {
			if (!override) {
				if (this.activeProviderId === 'onnx-worker') {
					usedOnnxPresetId = this.selectedOnnxPreset.id;
				}
				result = await this.activeProvider.recognize(input, mergedOptions);
			} else if (override.providerId === 'onnx-worker') {
				const preset =
					ONNX_MODEL_PRESETS.find((p) => p.id === override.onnxPresetId) ?? this.selectedOnnxPreset;
				usedOnnxPresetId = preset.id;
				result = await this.providers['onnx-worker'].recognize(input, {
					...mergedOptions,
					preset
				});
			} else {
				result = await this.providers[override.providerId].recognize(input, mergedOptions);
			}
		} finally {
			callerSignal?.removeEventListener('abort', onCallerAbort);
			this.activeRecognitions.delete(ac);
		}

		if (
			effectiveProviderId === 'onnx-worker' &&
			usedOnnxPresetId !== null &&
			!(this.cacheChecked && this.isPresetCached(usedOnnxPresetId))
		) {
			void this.refreshCacheStatus();
		}

		return result;
	}

	constructor(options: OcrSettingsStoreOptions = {}) {
		this.allowMockProvider = options.allowMockProvider ?? import.meta.env.DEV;
		const initial = loadStoredSettings();
		const storedProvider = initial.providerId ?? 'onnx-worker';
		this.activeProviderId =
			!this.allowMockProvider && storedProvider === 'mock' ? 'onnx-worker' : storedProvider;
		this.onnxPresetId = initial.onnxPresetId ?? ONNX_MODEL_PRESETS[0].id;
		this.ollamaUrl = initial.ollamaUrl ?? DEFAULT_OLLAMA_URL;
		this.ollamaModel = initial.ollamaModel ?? DEFAULT_OLLAMA_MODEL;
		this.byokVendor = initial.byokVendor ?? 'gemini';
		this.byokApiKey = initial.byokApiKey ?? '';
		this.byokModel = initial.byokModel ?? DEFAULT_BYOK_MODELS[this.byokVendor];

		this.providers = {
			'onnx-worker': createOnnxOcrProvider({
				getPreset: () => this.selectedOnnxPreset,
				workerFactory: options.workerFactory
			}),
			ollama: createOllamaOcrProvider(() => ({
				baseUrl: this.ollamaUrl,
				model: this.ollamaModel
			})),
			byok: createByokOcrProvider(() => ({
				vendor: this.byokVendor,
				apiKey: this.byokApiKey,
				model: this.byokModel
			})),
			mock: createMockOcrProvider()
		};

		if (typeof caches !== 'undefined') {
			void this.refreshCacheStatus();
		}
	}

	persist(): void {
		if (typeof localStorage === 'undefined') return;
		const payload: StoredOcrSettings = {
			providerId: this.activeProviderId,
			onnxPresetId: this.onnxPresetId,
			ollamaUrl: this.ollamaUrl,
			ollamaModel: this.ollamaModel,
			byokVendor: this.byokVendor,
			byokApiKey: this.byokApiKey,
			byokModel: this.byokModel
		};
		try {
			localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
		} catch {
			// Ignore storage quota errors
		}
	}

	setProviderId(id: OcrProviderId): void {
		if (!this.allowMockProvider && id === 'mock') return;
		const previousId = this.activeProviderId;
		this.activeProviderId = id;
		this.persist();
		if (previousId === 'onnx-worker' && id !== 'onnx-worker') {
			this.providers['onnx-worker'].dispose?.();
		}
	}

	setOnnxPresetId(id: string): void {
		this.onnxPresetId = id;
		this.persist();
	}

	setOllamaUrl(url: string): void {
		this.ollamaUrl = url;
		this.persist();
	}

	setOllamaModel(model: string): void {
		this.ollamaModel = model;
		this.persist();
	}

	setByokVendor(vendor: ByokVendor): void {
		this.byokVendor = vendor;
		this.byokModel = DEFAULT_BYOK_MODELS[vendor];
		this.persist();
	}

	setByokApiKey(key: string): void {
		this.byokApiKey = key;
		this.persist();
	}

	setByokModel(model: string): void {
		this.byokModel = model;
		this.persist();
	}

	private showToast(message: string): void {
		this.cacheToast = message;
		if (this.toastTimer !== null) {
			clearTimeout(this.toastTimer);
		}
		this.toastTimer = setTimeout(() => {
			if (this.cacheToast === message) {
				this.cacheToast = null;
			}
			this.toastTimer = null;
		}, 2400);
	}

	dispose(): void {
		for (const ac of [...this.activeRecognitions]) {
			ac.abort();
		}
		this.activeRecognitions.clear();
		this.providers['onnx-worker'].dispose?.();
		if (this.toastTimer !== null) {
			clearTimeout(this.toastTimer);
			this.toastTimer = null;
		}
	}

	async flushCache(): Promise<void> {
		this.providers['onnx-worker'].dispose?.();
		const result = await clearModelCaches();
		this.modelCacheEntries = createEmptyCacheEntries();
		await this.refreshCacheStatus({ force: true });
		if (!result.supported) {
			this.showToast('Cache API unavailable on this origin');
		} else if (result.deletedCaches.length === 0) {
			this.showToast('Model cache is already empty');
		} else {
			this.showToast(
				`Flushed ${result.deletedCaches.length} model cache${result.deletedCaches.length > 1 ? 's' : ''}`
			);
		}
	}

	async resetAll(): Promise<void> {
		this.providers['onnx-worker'].dispose?.();
		await clearModelCaches();
		this.modelCacheEntries = createEmptyCacheEntries();
		await this.refreshCacheStatus({ force: true });
		this.activeProviderId = 'onnx-worker';
		this.onnxPresetId = ONNX_MODEL_PRESETS[0].id;
		this.ollamaUrl = DEFAULT_OLLAMA_URL;
		this.ollamaModel = DEFAULT_OLLAMA_MODEL;
		this.byokVendor = 'gemini';
		this.byokApiKey = '';
		this.byokModel = DEFAULT_BYOK_MODELS.gemini;
		if (typeof localStorage !== 'undefined') {
			try {
				localStorage.removeItem(SETTINGS_STORAGE_KEY);
			} catch {
				// ignore
			}
		}
		this.showToast('Cleared all saved browser data');
	}
}

let sharedOcrSettingsStore: OcrSettingsStore | null = null;
let sharedOcrSettingsCleanup: (() => void) | null = null;

export function getSharedOcrSettingsStore(options?: OcrSettingsStoreOptions): OcrSettingsStore {
	if (!sharedOcrSettingsStore) {
		let created: OcrSettingsStore | null = null;
		sharedOcrSettingsCleanup = $effect.root(() => {
			created = new OcrSettingsStore(options);
		});
		sharedOcrSettingsStore = created ?? new OcrSettingsStore(options);
	}
	return sharedOcrSettingsStore;
}

export function resetSharedOcrSettingsStore(): void {
	sharedOcrSettingsStore?.dispose();
	sharedOcrSettingsStore = null;
	sharedOcrSettingsCleanup?.();
	sharedOcrSettingsCleanup = null;
}
