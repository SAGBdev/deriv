import { isRecord } from '#lib/ocr/http.ts';
import {
	DEFAULT_BYOK_MODELS,
	DEFAULT_OLLAMA_MODEL,
	DEFAULT_OLLAMA_URL,
	ONNX_MODEL_PRESETS,
	type ByokVendor,
	type OnnxDevicePreference
} from '#lib/ocr/metadata.ts';
import { isOcrProviderId, isValidOnnxPresetId } from '#lib/ocr/selection.ts';
import type { OcrProviderId } from '#lib/ocr/types.ts';

export const SETTINGS_STORAGE_KEY = 'deriv:ocr-settings:v1';

export interface StoredOcrSettings {
	providerId: OcrProviderId;
	onnxPresetId: string;
	onnxDevicePreference: OnnxDevicePreference;
	ollamaUrl: string;
	ollamaModel: string;
	byokVendor: ByokVendor;
	byokApiKey: string;
	byokModel: string;
}

export type SettingsStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function isByokVendor(value: unknown): value is ByokVendor {
	return value === 'gemini' || value === 'openai';
}

export function isOnnxDevicePreference(value: unknown): value is OnnxDevicePreference {
	return value === 'auto' || value === 'webgpu' || value === 'wasm';
}

export function createDefaultOcrSettings(): StoredOcrSettings {
	return {
		providerId: 'onnx-worker',
		onnxPresetId: ONNX_MODEL_PRESETS[0].id,
		onnxDevicePreference: 'auto',
		ollamaUrl: DEFAULT_OLLAMA_URL,
		ollamaModel: DEFAULT_OLLAMA_MODEL,
		byokVendor: 'gemini',
		byokApiKey: '',
		byokModel: DEFAULT_BYOK_MODELS.gemini
	};
}

export function parseStoredOcrSettings(raw: unknown): Partial<StoredOcrSettings> {
	if (!isRecord(raw)) return {};

	const parsed: Partial<StoredOcrSettings> = {};
	if (isOcrProviderId(raw.providerId)) {
		parsed.providerId = raw.providerId;
	}
	if (isValidOnnxPresetId(raw.onnxPresetId)) {
		parsed.onnxPresetId = raw.onnxPresetId;
	}
	if (isOnnxDevicePreference(raw.onnxDevicePreference)) {
		parsed.onnxDevicePreference = raw.onnxDevicePreference;
	}
	if (typeof raw.ollamaUrl === 'string') {
		parsed.ollamaUrl = raw.ollamaUrl;
	}
	if (typeof raw.ollamaModel === 'string') {
		parsed.ollamaModel = raw.ollamaModel;
	}
	if (isByokVendor(raw.byokVendor)) {
		parsed.byokVendor = raw.byokVendor;
	}
	if (typeof raw.byokApiKey === 'string') {
		parsed.byokApiKey = raw.byokApiKey;
	}
	if (typeof raw.byokModel === 'string') {
		parsed.byokModel = raw.byokModel;
	}
	return parsed;
}

export class OcrSettingsRepository {
	private readonly storageOverride?: SettingsStorageLike | null;
	private readonly storageKey: string;

	constructor(options?: { storage?: SettingsStorageLike | null; storageKey?: string }) {
		this.storageOverride = options?.storage;
		this.storageKey = options?.storageKey ?? SETTINGS_STORAGE_KEY;
	}

	private getStorage(): SettingsStorageLike | null {
		if (this.storageOverride !== undefined) {
			return this.storageOverride;
		}
		return typeof localStorage !== 'undefined' ? localStorage : null;
	}

	loadStoredSettings(): Partial<StoredOcrSettings> {
		const storage = this.getStorage();
		if (!storage) return {};
		try {
			const raw = storage.getItem(this.storageKey);
			if (!raw) return {};
			return parseStoredOcrSettings(JSON.parse(raw));
		} catch {
			return {};
		}
	}

	load(): StoredOcrSettings {
		const defaults = createDefaultOcrSettings();
		const initial = this.loadStoredSettings();
		const byokVendor = initial.byokVendor ?? defaults.byokVendor;

		return {
			providerId: initial.providerId ?? defaults.providerId,
			onnxPresetId: initial.onnxPresetId ?? defaults.onnxPresetId,
			onnxDevicePreference: initial.onnxDevicePreference ?? defaults.onnxDevicePreference,
			ollamaUrl: initial.ollamaUrl ?? defaults.ollamaUrl,
			ollamaModel: initial.ollamaModel ?? defaults.ollamaModel,
			byokVendor,
			byokApiKey: initial.byokApiKey ?? defaults.byokApiKey,
			byokModel: initial.byokModel ?? DEFAULT_BYOK_MODELS[byokVendor]
		};
	}

	save(settings: StoredOcrSettings): void {
		const storage = this.getStorage();
		if (!storage) return;
		try {
			storage.setItem(this.storageKey, JSON.stringify(settings));
		} catch {
			// Ignore storage quota errors
		}
	}

	clear(): void {
		const storage = this.getStorage();
		if (!storage) return;
		try {
			storage.removeItem(this.storageKey);
		} catch {
			// Ignore storage errors
		}
	}
}
