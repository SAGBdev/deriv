import { describe, expect, it } from 'vitest';
import { DEFAULT_BYOK_MODELS } from './byok';
import { DEFAULT_OLLAMA_MODEL, DEFAULT_OLLAMA_URL } from './ollama';
import { ONNX_MODEL_PRESETS } from './onnx';
import {
	createDefaultOcrSettings,
	OcrSettingsRepository,
	parseStoredOcrSettings,
	SETTINGS_STORAGE_KEY,
	type SettingsStorageLike
} from './settings-repository';

function createMemoryStorage(initial?: Record<string, string>): SettingsStorageLike & {
	map: Map<string, string>;
} {
	const map = new Map<string, string>(Object.entries(initial ?? {}));
	return {
		map,
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => {
			map.set(key, value);
		},
		removeItem: (key) => {
			map.delete(key);
		}
	};
}

describe('OcrSettingsRepository', () => {
	it('rejects non-object JSON values and malformed JSON strings', () => {
		for (const raw of ['null', '42', '"string"', 'true', '["onnx-worker"]', '{broken json']) {
			const storage = createMemoryStorage({ [SETTINGS_STORAGE_KEY]: raw });
			const repo = new OcrSettingsRepository({ storage });
			expect(repo.loadStoredSettings()).toEqual({});
		}
	});

	it('rejects unknown providerId, onnxPresetId, byokVendor, and non-string fields', () => {
		const storage = createMemoryStorage({
			[SETTINGS_STORAGE_KEY]: JSON.stringify({
				providerId: 'unknown-provider',
				onnxPresetId: 'non-existent-preset',
				byokVendor: 'anthropic',
				ollamaUrl: 12345,
				ollamaModel: null,
				byokApiKey: ['secret'],
				byokModel: { name: 'gpt-4o' }
			})
		});
		const repo = new OcrSettingsRepository({ storage });

		expect(repo.loadStoredSettings()).toEqual({});
		expect(repo.load(true)).toEqual(createDefaultOcrSettings());
	});

	it('retains valid fields while dropping only invalid fields and falling back safely', () => {
		const validPresetId = ONNX_MODEL_PRESETS[1].id;
		const storage = createMemoryStorage({
			[SETTINGS_STORAGE_KEY]: JSON.stringify({
				providerId: 'byok',
				onnxPresetId: validPresetId,
				ollamaUrl: 'http://127.0.0.1:11434',
				ollamaModel: 99,
				byokVendor: 'openai',
				byokApiKey: 'sk-valid',
				byokModel: null
			})
		});
		const repo = new OcrSettingsRepository({ storage });

		expect(repo.loadStoredSettings()).toEqual({
			providerId: 'byok',
			onnxPresetId: validPresetId,
			ollamaUrl: 'http://127.0.0.1:11434',
			byokVendor: 'openai',
			byokApiKey: 'sk-valid'
		});

		expect(repo.load(true)).toEqual({
			providerId: 'byok',
			onnxPresetId: validPresetId,
			ollamaUrl: 'http://127.0.0.1:11434',
			ollamaModel: DEFAULT_OLLAMA_MODEL,
			byokVendor: 'openai',
			byokApiKey: 'sk-valid',
			byokModel: DEFAULT_BYOK_MODELS.openai
		});
	});

	it('falls back to onnx-worker when mock is stored but allowMockProvider is false', () => {
		const storage = createMemoryStorage({
			[SETTINGS_STORAGE_KEY]: JSON.stringify({ providerId: 'mock' })
		});
		const repo = new OcrSettingsRepository({ storage });

		expect(repo.load(false).providerId).toBe('onnx-worker');
		expect(repo.load(true).providerId).toBe('mock');
	});

	it('saves and clears settings under deriv:ocr-settings:v1', () => {
		const storage = createMemoryStorage();
		const repo = new OcrSettingsRepository({ storage });
		const settings = {
			providerId: 'ollama' as const,
			onnxPresetId: ONNX_MODEL_PRESETS[2].id,
			ollamaUrl: DEFAULT_OLLAMA_URL,
			ollamaModel: 'llava',
			byokVendor: 'gemini' as const,
			byokApiKey: '',
			byokModel: DEFAULT_BYOK_MODELS.gemini
		};

		repo.save(settings);
		expect(storage.map.has(SETTINGS_STORAGE_KEY)).toBe(true);
		expect(repo.loadStoredSettings()).toEqual(settings);

		repo.clear();
		expect(storage.map.has(SETTINGS_STORAGE_KEY)).toBe(false);
		expect(parseStoredOcrSettings(undefined)).toEqual({});
	});
});
