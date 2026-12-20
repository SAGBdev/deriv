import type { ByokVendor } from '#lib/ocr/byok.ts';
import type { ModelCacheEntry } from '#lib/ocr/cache.ts';
import { ONNX_MODEL_PRESETS, type OnnxModelPreset } from '#lib/ocr/onnx.ts';
import type { OcrModelOption, OcrModelSelection, OcrProviderId } from '#lib/ocr/types.ts';

export function isOcrProviderId(value: unknown): value is OcrProviderId {
	return value === 'onnx-worker' || value === 'ollama' || value === 'byok' || value === 'mock';
}

export function isValidOnnxPresetId(value: unknown): value is string {
	return typeof value === 'string' && ONNX_MODEL_PRESETS.some((preset) => preset.id === value);
}

export function createModelSelection(
	providerId: OcrProviderId,
	onnxPresetId: string
): OcrModelSelection {
	if (providerId === 'onnx-worker') {
		return { providerId: 'onnx-worker', onnxPresetId };
	}
	return { providerId };
}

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
		if (isValidOnnxPresetId(onnxPresetId)) {
			return { providerId: 'onnx-worker', onnxPresetId };
		}
		return null;
	}
	if (value === 'ollama' || value === 'byok' || value === 'mock') {
		return { providerId: value };
	}
	return null;
}

export function parseModelSelectionObject(value: unknown): OcrModelSelection | null {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
	const raw = value as Record<string, unknown>;
	if (
		raw.providerId === 'onnx-worker' &&
		typeof raw.onnxPresetId === 'string' &&
		raw.onnxPresetId.length > 0
	) {
		return { providerId: 'onnx-worker', onnxPresetId: raw.onnxPresetId };
	}
	if (raw.providerId === 'ollama' || raw.providerId === 'byok' || raw.providerId === 'mock') {
		return { providerId: raw.providerId };
	}
	return null;
}

export interface ModelSelectionFormatContext {
	selectedOnnxPreset: OnnxModelPreset;
	ollamaModel: string;
	byokVendor: ByokVendor;
	byokModel: string;
	byokApiKey: string;
	allowMockProvider: boolean;
	modelCacheEntries: Readonly<Record<string, ModelCacheEntry>>;
}

export function formatActiveModelSummary(
	providerId: OcrProviderId,
	ctx: Pick<
		ModelSelectionFormatContext,
		'selectedOnnxPreset' | 'ollamaModel' | 'byokVendor' | 'byokModel'
	>
): string {
	if (providerId === 'onnx-worker') return ctx.selectedOnnxPreset.label;
	if (providerId === 'ollama') return ctx.ollamaModel.trim() || 'Ollama';
	if (providerId === 'byok') {
		return ctx.byokModel.trim() || (ctx.byokVendor === 'gemini' ? 'Gemini' : 'OpenAI');
	}
	return 'Mock OCR';
}

export function formatModelSelectionLabel(
	selection: OcrModelSelection,
	ctx: Pick<
		ModelSelectionFormatContext,
		'selectedOnnxPreset' | 'ollamaModel' | 'byokVendor' | 'byokModel'
	>
): string {
	if (selection.providerId === 'onnx-worker') {
		const preset = ONNX_MODEL_PRESETS.find((p) => p.id === selection.onnxPresetId);
		return preset ? preset.label : ctx.selectedOnnxPreset.label;
	}
	if (selection.providerId === 'ollama') {
		return ctx.ollamaModel.trim() ? `Ollama · ${ctx.ollamaModel.trim()}` : 'Ollama';
	}
	if (selection.providerId === 'byok') {
		return ctx.byokModel.trim() || (ctx.byokVendor === 'gemini' ? 'Gemini' : 'OpenAI');
	}
	return 'Mock OCR';
}

export function buildModelOptions(
	ctx: Pick<
		ModelSelectionFormatContext,
		| 'ollamaModel'
		| 'byokVendor'
		| 'byokModel'
		| 'byokApiKey'
		| 'allowMockProvider'
		| 'modelCacheEntries'
	>
): OcrModelOption[] {
	const onnxOptions: OcrModelOption[] = ONNX_MODEL_PRESETS.map((preset) => {
		const selection: OcrModelSelection = { providerId: 'onnx-worker', onnxPresetId: preset.id };
		const cached = ctx.modelCacheEntries[preset.id]?.cached ?? false;
		const label = cached ? `${preset.name} · Cached (${preset.tagline})` : preset.label;
		return {
			value: serializeModelSelection(selection),
			label,
			group: 'onnx',
			selection
		};
	});

	const ollamaLabel = ctx.ollamaModel.trim() ? `Ollama · ${ctx.ollamaModel.trim()}` : 'Ollama';
	const byokVendorName = ctx.byokVendor === 'gemini' ? 'Gemini' : 'OpenAI';
	const byokModelName = ctx.byokModel.trim();
	const byokBase = byokModelName ? `${byokVendorName} · ${byokModelName}` : byokVendorName;
	const byokLabel = ctx.byokApiKey.trim() ? byokBase : `${byokBase} (no key)`;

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

	if (ctx.allowMockProvider) {
		providerOptions.push({
			value: 'mock',
			label: 'Mock OCR',
			group: 'providers',
			selection: { providerId: 'mock' }
		});
	}

	return [...onnxOptions, ...providerOptions];
}
