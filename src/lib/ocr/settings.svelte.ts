import { createByokOcrProvider, DEFAULT_BYOK_MODELS, type ByokVendor } from '#lib/ocr/byok.ts';
import { clearModelCaches } from '#lib/ocr/cache.ts';
import { createMockOcrProvider } from '#lib/ocr/mock.ts';
import {
	createOllamaOcrProvider,
	DEFAULT_OLLAMA_MODEL,
	DEFAULT_OLLAMA_URL
} from '#lib/ocr/ollama.ts';
import { createOnnxOcrProvider, ONNX_MODEL_PRESETS, type OnnxOcrProvider } from '#lib/ocr/onnx.ts';
import type {
	OcrInput,
	OcrModelOption,
	OcrModelSelection,
	OcrProvider,
	OcrProviderId,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';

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

export class OcrSettingsStore {
	activeProviderId = $state<OcrProviderId>('onnx-worker');
	onnxPresetId = $state<string>(ONNX_MODEL_PRESETS[0].id);
	ollamaUrl = $state<string>(DEFAULT_OLLAMA_URL);
	ollamaModel = $state<string>(DEFAULT_OLLAMA_MODEL);
	byokVendor = $state<ByokVendor>('gemini');
	byokApiKey = $state<string>('');
	byokModel = $state<string>(DEFAULT_BYOK_MODELS.gemini);
	cacheToast = $state<string | null>(null);

	readonly selectedOnnxPreset = $derived(
		ONNX_MODEL_PRESETS.find((p) => p.id === this.onnxPresetId) ?? ONNX_MODEL_PRESETS[0]
	);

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
			return {
				value: serializeModelSelection(selection),
				label: preset.label,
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
			},
			{
				value: 'mock',
				label: 'Mock OCR',
				group: 'providers',
				selection: { providerId: 'mock' }
			}
		];

		return [...onnxOptions, ...providerOptions];
	});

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

	recognize(
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	): Promise<OcrResult> {
		if (!override) {
			return this.activeProvider.recognize(input, options);
		}
		if (override.providerId === 'onnx-worker') {
			const preset =
				ONNX_MODEL_PRESETS.find((p) => p.id === override.onnxPresetId) ?? this.selectedOnnxPreset;
			return this.providers['onnx-worker'].recognize(input, {
				...options,
				preset
			});
		}
		return this.providers[override.providerId].recognize(input, options);
	}

	constructor() {
		const initial = loadStoredSettings();
		this.activeProviderId = initial.providerId ?? 'onnx-worker';
		this.onnxPresetId = initial.onnxPresetId ?? ONNX_MODEL_PRESETS[0].id;
		this.ollamaUrl = initial.ollamaUrl ?? DEFAULT_OLLAMA_URL;
		this.ollamaModel = initial.ollamaModel ?? DEFAULT_OLLAMA_MODEL;
		this.byokVendor = initial.byokVendor ?? 'gemini';
		this.byokApiKey = initial.byokApiKey ?? '';
		this.byokModel = initial.byokModel ?? DEFAULT_BYOK_MODELS[this.byokVendor];

		this.providers = {
			'onnx-worker': createOnnxOcrProvider({
				getPreset: () => this.selectedOnnxPreset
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
		this.activeProviderId = id;
		this.persist();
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
		setTimeout(() => {
			if (this.cacheToast === message) {
				this.cacheToast = null;
			}
		}, 2400);
	}

	async flushCache(): Promise<void> {
		this.providers['onnx-worker'].dispose?.();
		const result = await clearModelCaches();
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
