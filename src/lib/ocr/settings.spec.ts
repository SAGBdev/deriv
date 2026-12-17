import { afterEach, describe, expect, it, vi } from 'vitest';
import { ONNX_MODEL_PRESETS } from './onnx';
import { OcrSettingsStore, parseModelSelection, serializeModelSelection } from './settings.svelte';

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
});
