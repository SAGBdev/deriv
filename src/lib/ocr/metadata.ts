import type { OnnxDevice, OnnxDevicePreference, OnnxDtype, OnnxRunnerMode } from './onnx-protocol';
import type { OcrProviderId } from './types';

export type { OnnxDevice, OnnxDevicePreference } from './onnx-protocol';

export interface OnnxModelPreset {
	id: string;
	modelId: string;
	name: string;
	tagline: string;
	label: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	preferredDevices: readonly OnnxDevice[];
	subfolder?: string;
	grayscale?: boolean;
	sizeHint: string;
	warning?: string;
}

export const ONNX_MODEL_PRESETS: readonly OnnxModelPreset[] = [
	{
		id: 'pix2text-mfr-1.5',
		modelId: 'strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage',
		name: 'Pix2Text MFR 1.5',
		tagline: 'Handwritten',
		label: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
		runner: 'pipeline',
		dtype: 'fp32',
		preferredDevices: ['webgpu', 'wasm'],
		subfolder: '',
		sizeHint: '~73 MB'
	},
	{
		id: 'formulanet',
		modelId: 'alephpi/FormulaNet',
		name: 'FormulaNet',
		tagline: 'Fast',
		label: 'FormulaNet (~80 MB · Fast)',
		runner: 'formulanet',
		dtype: 'fp32',
		preferredDevices: ['webgpu', 'wasm'],
		sizeHint: '~80 MB'
	},
	{
		id: 'texify',
		modelId: 'Xenova/texify2',
		name: 'Texify 2 q8',
		tagline: 'Multi-line',
		label: 'Texify 2 q8 (~320 MB · Multi-line)',
		runner: 'pipeline',
		dtype: 'q8',
		preferredDevices: ['wasm'],
		sizeHint: '~320 MB'
	},
	{
		id: 'texteller3',
		modelId: 'onnx-community/TexTeller3-ONNX',
		name: 'TexTeller 3 fp16',
		tagline: 'Highest accuracy · Heavy',
		label: 'TexTeller 3 fp16 (~630 MB · Highest accuracy)',
		runner: 'pipeline',
		dtype: 'fp16',
		preferredDevices: ['webgpu', 'wasm'],
		grayscale: true,
		sizeHint: '~630 MB',
		warning:
			'Heavy download (~630 MB fp16), but highest accuracy — uses WebGPU when available, slower on WASM.'
	}
] as const;

export const DEFAULT_ONNX_MODEL_ID = ONNX_MODEL_PRESETS[0].modelId;

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
export const DEFAULT_OLLAMA_MODEL = 'qwen2.5vl';
export const OLLAMA_ORIGIN_FALLBACK = 'https://your-deriv-origin';

export function getOllamaOriginExample(
	locationLike: Pick<Location, 'origin'> | null | undefined = globalThis.location
): string {
	const origin = locationLike?.origin;
	if (typeof origin === 'string' && /^https?:\/\//i.test(origin)) {
		return origin;
	}
	return OLLAMA_ORIGIN_FALLBACK;
}

export type ByokVendor = 'gemini' | 'openai';

export interface ByokVendorOption {
	id: ByokVendor;
	label: string;
	apiKeyPlaceholder: string;
}

export const BYOK_VENDOR_OPTIONS: readonly ByokVendorOption[] = [
	{ id: 'gemini', label: 'Google Gemini', apiKeyPlaceholder: 'AIza…' },
	{ id: 'openai', label: 'OpenAI', apiKeyPlaceholder: 'sk-…' }
] as const;

export const DEFAULT_BYOK_MODELS: Record<ByokVendor, string> = {
	gemini: 'gemini-2.5-flash',
	openai: 'gpt-4o-mini'
};

export interface OnnxDeviceOption {
	id: OnnxDevicePreference;
	label: string;
}

export const ONNX_DEVICE_OPTIONS: readonly OnnxDeviceOption[] = [
	{ id: 'auto', label: 'Auto' },
	{ id: 'webgpu', label: 'WebGPU' },
	{ id: 'wasm', label: 'WASM' }
] as const;

export const OCR_PROVIDER_ORDER: readonly OcrProviderId[] = [
	'onnx-worker',
	'ollama',
	'byok'
] as const;

export const OCR_PROVIDER_LABELS: Readonly<Record<OcrProviderId, string>> = {
	'onnx-worker': 'In-Browser ONNX',
	ollama: 'Ollama (Local)',
	byok: 'BYOK (Gemini / OpenAI)'
};
