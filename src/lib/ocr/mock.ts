import { cleanLatexOutput } from './latex';
import type { OcrInput, OcrProvider, OcrRecognizeOptions, OcrResult } from './types';

export interface MockOcrOptions {
	delayMs?: number;
	sampleLatex?: string;
}

const DEFAULT_SAMPLE_LATEX = String.raw`\int_{0}^{\infty} e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}`;

function wait(ms: number, signal?: AbortSignal): Promise<void> {
	if (ms <= 0) {
		return signal?.aborted
			? Promise.reject(new DOMException('OCR aborted', 'AbortError'))
			: Promise.resolve();
	}

	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new DOMException('OCR aborted', 'AbortError'));
			return;
		}

		const onAbort = () => {
			clearTimeout(timer);
			reject(new DOMException('OCR aborted', 'AbortError'));
		};

		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);

		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

export function createMockOcrProvider(options: MockOcrOptions = {}): OcrProvider {
	const delayMs = options.delayMs ?? 120;
	const sampleLatex = options.sampleLatex ?? DEFAULT_SAMPLE_LATEX;

	return {
		id: 'mock',
		label: 'Mock OCR',
		async recognize(
			input: OcrInput,
			signalOrOptions?: AbortSignal | OcrRecognizeOptions
		): Promise<OcrResult> {
			const signal =
				signalOrOptions instanceof AbortSignal ? signalOrOptions : signalOrOptions?.signal;
			const start = performance.now();
			await wait(delayMs, signal);

			const rawText = `$$\n${sampleLatex}\n$$`;
			return {
				latex: cleanLatexOutput(rawText),
				rawText,
				providerId: 'mock',
				durationMs: Math.round(performance.now() - start),
				note: `Mock provider active (${input.width}×${input.height}px PNG captured). Edit LaTeX below or wire a real OcrProvider later.`
			};
		}
	};
}
