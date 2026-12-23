import type { OnnxDtype, OnnxRunnerMode } from './onnx.worker';
import type { OcrProviderId } from './types';

export interface OnnxModelPreset {
	id: string;
	modelId: string;
	name: string;
	tagline: string;
	label: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	subfolder?: string;
	sizeHint: string;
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
		sizeHint: '~80 MB'
	},
	{
		id: 'texify',
		modelId: 'Xenova/texify',
		name: 'Texify q8',
		tagline: 'Multi-line',
		label: 'Texify q8 (~240 MB · Multi-line)',
		runner: 'pipeline',
		dtype: 'q8',
		sizeHint: '~240 MB'
	},
	{
		id: 'nougat-latex',
		modelId: 'onnx-community/nougat-latex-base-ONNX',
		name: 'Nougat-LaTeX q8',
		tagline: 'Apache-2.0',
		label: 'Nougat-LaTeX q8 (~250 MB · Apache-2.0)',
		runner: 'pipeline',
		dtype: 'q8',
		sizeHint: '~250 MB'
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

export const DEFAULT_BYOK_MODELS: Record<ByokVendor, string> = {
	gemini: 'gemini-2.5-flash',
	openai: 'gpt-4o-mini'
};

export const OCR_PROVIDER_LABELS: Readonly<Record<OcrProviderId, string>> = {
	'onnx-worker': 'In-Browser ONNX',
	ollama: 'Ollama (Local)',
	byok: 'BYOK (Gemini / OpenAI)',
	mock: 'Mock OCR'
};
