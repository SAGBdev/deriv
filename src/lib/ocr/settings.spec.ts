import { describe, expect, it } from 'vitest';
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
});
