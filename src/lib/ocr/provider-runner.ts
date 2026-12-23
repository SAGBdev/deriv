import { cleanLatexOutput } from '#lib/latex/format.ts';
import type {
	OcrModelSelection,
	OcrProgress,
	OcrProviderId,
	OcrRecognizeOptions,
	OcrResult
} from './types';

export interface NormalizedRecognizeOptions {
	signal?: AbortSignal;
	onProgress?: (progress: OcrProgress) => void;
	selection?: OcrModelSelection;
}

export interface ProviderExecutionResult {
	rawText: string;
	note?: string | ((durationMs: number) => string);
}

export function normalizeRecognizeOptions(
	signalOrOptions?: AbortSignal | OcrRecognizeOptions
): NormalizedRecognizeOptions {
	if (!signalOrOptions) return {};
	if (signalOrOptions instanceof AbortSignal) {
		return { signal: signalOrOptions };
	}
	return signalOrOptions;
}

export async function runOcrProvider(
	providerId: OcrProviderId,
	signalOrOptions: AbortSignal | OcrRecognizeOptions | undefined,
	execute: (options: NormalizedRecognizeOptions) => Promise<ProviderExecutionResult>
): Promise<OcrResult> {
	const normalized = normalizeRecognizeOptions(signalOrOptions);
	if (normalized.signal?.aborted) {
		throw new DOMException('OCR aborted', 'AbortError');
	}

	const start = performance.now();
	const { rawText, note } = await execute(normalized);
	const durationMs = Math.round(performance.now() - start);

	return {
		latex: cleanLatexOutput(rawText),
		rawText,
		providerId,
		durationMs,
		note: typeof note === 'function' ? note(durationMs) : note
	};
}
