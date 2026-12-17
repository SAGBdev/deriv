import { resolveOcrImageBase64 } from './image-encoding';
import { cleanLatexOutput } from './latex';
import type { OcrInput, OcrProvider, OcrRecognizeOptions, OcrResult } from './types';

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

const SYSTEM_PROMPT =
	'Transcribe the mathematical expression or derivation in this image into clean LaTeX. Return ONLY the LaTeX expression without explanation or markdown code fences.';

export interface OllamaOcrConfig {
	baseUrl: string;
	model: string;
}

export function createOllamaOcrProvider(
	getConfig: () => OllamaOcrConfig,
	fetchImpl: typeof fetch = fetch
): OcrProvider {
	return {
		id: 'ollama',
		label: 'Ollama (Local)',
		async recognize(
			input: OcrInput,
			signalOrOptions?: AbortSignal | OcrRecognizeOptions
		): Promise<OcrResult> {
			const signal =
				signalOrOptions instanceof AbortSignal ? signalOrOptions : signalOrOptions?.signal;
			const onProgress =
				signalOrOptions instanceof AbortSignal ? undefined : signalOrOptions?.onProgress;

			const { baseUrl, model } = getConfig();
			const endpoint = `${baseUrl.replace(/\/+$/, '')}/api/chat`;
			const start = performance.now();

			onProgress?.({
				status: 'recognizing',
				message: `Sending crop to Ollama (${model})…`
			});

			const base64 = await resolveOcrImageBase64(input, signal);

			let response: Response;
			try {
				response = await fetchImpl(endpoint, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					signal,
					body: JSON.stringify({
						model,
						stream: false,
						messages: [
							{
								role: 'user',
								content: SYSTEM_PROMPT,
								images: [base64]
							}
						]
					})
				});
			} catch (err) {
				if (err instanceof DOMException && err.name === 'AbortError') throw err;
				const origin = getOllamaOriginExample();
				throw new Error(
					`Could not reach Ollama at ${endpoint}. Make sure Ollama is running and started with OLLAMA_ORIGINS="${origin}" to allow browser CORS requests.`,
					{ cause: err }
				);
			}

			if (!response.ok) {
				const detail = await response.text().catch(() => '');
				throw new Error(
					`Ollama error (${response.status}): ${detail.trim() || response.statusText}. Check that model "${model}" is pulled.`
				);
			}

			const payload = (await response.json()) as {
				message?: { content?: string };
			};
			const rawText = payload.message?.content ?? '';
			const durationMs = Math.round(performance.now() - start);

			return {
				latex: cleanLatexOutput(rawText),
				rawText,
				providerId: 'ollama',
				durationMs,
				note: `Ollama · ${model} · ${durationMs}ms`
			};
		}
	};
}
