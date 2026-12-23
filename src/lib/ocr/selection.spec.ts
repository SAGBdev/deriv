import { describe, expect, it } from 'vitest';
import { ONNX_MODEL_PRESETS } from './onnx';
import {
	createModelSelection,
	parseModelSelection,
	parseModelSelectionObject,
	serializeModelSelection
} from './selection';

describe('selection helpers', () => {
	it('creates typed selections for onnx-worker and non-onnx providers', () => {
		expect(createModelSelection('onnx-worker', ONNX_MODEL_PRESETS[1].id)).toEqual({
			providerId: 'onnx-worker',
			onnxPresetId: ONNX_MODEL_PRESETS[1].id
		});
		expect(createModelSelection('ollama', ONNX_MODEL_PRESETS[0].id)).toEqual({
			providerId: 'ollama'
		});
	});

	it('serializes and parses string selections', () => {
		expect(serializeModelSelection(null)).toBe('');
		expect(parseModelSelection('')).toBeNull();
		expect(parseModelSelection(`onnx-worker:${ONNX_MODEL_PRESETS[0].id}`)).toEqual({
			providerId: 'onnx-worker',
			onnxPresetId: ONNX_MODEL_PRESETS[0].id
		});
		expect(parseModelSelection('onnx-worker:unknown')).toBeNull();
		expect(parseModelSelection('byok')).toEqual({ providerId: 'byok' });
		expect(parseModelSelection('unknown')).toBeNull();
	});

	it('parses persisted selection objects and rejects malformed values', () => {
		expect(
			parseModelSelectionObject({ providerId: 'onnx-worker', onnxPresetId: 'texify' })
		).toEqual({
			providerId: 'onnx-worker',
			onnxPresetId: 'texify'
		});
		expect(parseModelSelectionObject({ providerId: 'ollama' })).toEqual({ providerId: 'ollama' });
		expect(parseModelSelectionObject({ providerId: 'byok' })).toEqual({ providerId: 'byok' });
		expect(parseModelSelectionObject({ providerId: 'mock' })).toEqual({ providerId: 'mock' });
		expect(parseModelSelectionObject({ providerId: 'onnx-worker', onnxPresetId: '' })).toBeNull();
		expect(
			parseModelSelectionObject({ providerId: 'onnx-worker', onnxPresetId: 'unknown-preset' })
		).toBeNull();
		expect(parseModelSelectionObject({ providerId: 'onnx-worker' })).toBeNull();
		expect(parseModelSelectionObject({ providerId: 'unknown' })).toBeNull();
		expect(parseModelSelectionObject(null)).toBeNull();
		expect(parseModelSelectionObject(['ollama'])).toBeNull();
		expect(parseModelSelectionObject('ollama')).toBeNull();
	});
});
