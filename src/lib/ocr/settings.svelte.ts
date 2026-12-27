import { SvelteSet } from 'svelte/reactivity';
import {
	BYOK_VENDOR_OPTIONS,
	DEFAULT_BYOK_MODELS,
	DEFAULT_OLLAMA_MODEL,
	DEFAULT_OLLAMA_URL,
	getOllamaOriginExample,
	OCR_PROVIDER_LABELS,
	OCR_PROVIDER_ORDER,
	ONNX_DEVICE_OPTIONS,
	ONNX_MODEL_PRESETS,
	type ByokVendor,
	type ByokVendorOption,
	type OnnxDeviceOption,
	type OnnxDevicePreference
} from '#lib/ocr/metadata.ts';
import * as modelSelection from '#lib/ocr/selection.ts';
import {
	createDefaultOcrSettings,
	OcrSettingsRepository,
	type StoredOcrSettings
} from '#lib/ocr/settings-repository.ts';
import type * as ocr from '#lib/ocr/types.ts';

export type ProviderChangeListener = (
	previousId: ocr.OcrProviderId,
	nextId: ocr.OcrProviderId
) => void;

export interface OcrProviderOption {
	id: ocr.OcrProviderId;
	label: string;
}

export interface OllamaDefaults {
	url: string;
	model: string;
}

export interface OcrSettingsStoreOptions {
	repository?: OcrSettingsRepository;
}

export class OcrSettingsStore {
	activeProviderId = $state<ocr.OcrProviderId>('onnx-worker');
	onnxPresetId = $state<string>(ONNX_MODEL_PRESETS[0].id);
	onnxDevicePreference = $state<OnnxDevicePreference>('auto');
	ollamaUrl = $state<string>('');
	ollamaModel = $state<string>('');
	byokVendor = $state<ByokVendor>('gemini');
	byokApiKey = $state<string>('');
	byokModel = $state<string>(DEFAULT_BYOK_MODELS.gemini);

	private readonly repository: OcrSettingsRepository;
	private readonly providerChangeListeners = new SvelteSet<ProviderChangeListener>();

	readonly providerOptions: readonly OcrProviderOption[] = OCR_PROVIDER_ORDER.map((id) => ({
		id,
		label: OCR_PROVIDER_LABELS[id]
	}));
	readonly onnxDeviceOptions: readonly OnnxDeviceOption[] = ONNX_DEVICE_OPTIONS;
	readonly ollamaDefaults: OllamaDefaults = {
		url: DEFAULT_OLLAMA_URL,
		model: DEFAULT_OLLAMA_MODEL
	};
	readonly ollamaOriginExample: string = getOllamaOriginExample();
	readonly byokVendors: readonly ByokVendorOption[] = BYOK_VENDOR_OPTIONS;

	readonly selectedOnnxPreset = $derived(
		ONNX_MODEL_PRESETS.find((p) => p.id === this.onnxPresetId) ?? ONNX_MODEL_PRESETS[0]
	);
	readonly activeModelSelection = $derived(
		modelSelection.createModelSelection(this.activeProviderId, this.onnxPresetId)
	);
	readonly activeProviderLabel = $derived(OCR_PROVIDER_LABELS[this.activeProviderId]);
	readonly activeModelSummary = $derived(
		modelSelection.formatActiveModelSummary(this.activeProviderId, this)
	);
	readonly byokApiKeyPlaceholder = $derived(
		BYOK_VENDOR_OPTIONS.find((vendor) => vendor.id === this.byokVendor)?.apiKeyPlaceholder ?? ''
	);

	constructor(options: OcrSettingsStoreOptions = {}) {
		this.repository = options.repository ?? new OcrSettingsRepository();
		this.applySettings(this.repository.load());
	}

	private applySettings(s: StoredOcrSettings): void {
		this.activeProviderId = s.providerId;
		this.onnxPresetId = s.onnxPresetId;
		this.onnxDevicePreference = s.onnxDevicePreference;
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

	onProviderChange(listener: ProviderChangeListener): () => void {
		this.providerChangeListeners.add(listener);
		return () => {
			this.providerChangeListeners.delete(listener);
		};
	}

	getSelectionLabel = (override: ocr.OcrModelSelection | null): string =>
		override ? modelSelection.formatModelSelectionLabel(override, this) : this.activeModelSummary;

	persist(): void {
		this.repository.save({
			providerId: this.activeProviderId,
			onnxPresetId: this.onnxPresetId,
			onnxDevicePreference: this.onnxDevicePreference,
			ollamaUrl: this.ollamaUrl,
			ollamaModel: this.ollamaModel,
			byokVendor: this.byokVendor,
			byokApiKey: this.byokApiKey,
			byokModel: this.byokModel
		});
	}

	setProviderId(id: ocr.OcrProviderId): void {
		const previousId = this.activeProviderId;
		this.update(() => (this.activeProviderId = id));
		if (previousId !== id) {
			for (const listener of this.providerChangeListeners) {
				listener(previousId, id);
			}
		}
	}

	setOnnxPresetId = (id: string): void => this.update(() => (this.onnxPresetId = id));
	setOnnxDevicePreference = (pref: OnnxDevicePreference): void =>
		this.update(() => (this.onnxDevicePreference = pref));
	setOllamaUrl = (url: string): void => this.update(() => (this.ollamaUrl = url));
	setOllamaModel = (model: string): void => this.update(() => (this.ollamaModel = model));
	setByokVendor = (vendor: ByokVendor): void =>
		this.update(() => {
			if (this.byokVendor !== vendor) {
				this.byokApiKey = '';
			}
			this.byokVendor = vendor;
			this.byokModel = DEFAULT_BYOK_MODELS[vendor];
		});
	setByokApiKey = (key: string): void => this.update(() => (this.byokApiKey = key));
	setByokModel = (model: string): void => this.update(() => (this.byokModel = model));

	resetSettings(): void {
		this.applySettings(createDefaultOcrSettings());
		this.repository.clear();
	}
}
