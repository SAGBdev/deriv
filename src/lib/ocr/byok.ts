import { resolveOcrImageBase64, resolveOcrImageDataUrl } from './image-encoding';
import { cleanLatexOutput } from './latex';
import type { OcrInput, OcrProvider, OcrRecognizeOptions, OcrResult } from './types';

export type ByokVendor = 'gemini' | 'openai';

export interface ByokOcrConfig {
	vendor: ByokVendor;
	apiKey: string;
	model: string;
	baseUrl?: string;
}

export const DEFAULT_BYOK_MODELS: Record<ByokVendor, string> = {
	gemini: 'gemini-2.5-flash',
	openai: 'gpt-4o-mini'
};

const PROMPT =
	'Transcribe the handwritten or printed mathematical expression/derivation in this image into clean LaTeX. Use \\begin{aligned}...\\end{aligned} for multi-line derivations. Return ONLY the LaTeX without explanation or markdown fences.';

async function recognizeWithGemini(
	input: OcrInput,
	config: ByokOcrConfig,
	fetchImpl: typeof fetch,
	signal?: AbortSignal
): Promise<string> {
	const base = (config.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
	const url = `${base}/v1beta/models/${encodeURIComponent(config.model)}:generateContent`;
	const apiKey = config.apiKey.trim();
	const base64 = await resolveOcrImageBase64(input, signal);

	const response = await fetchImpl(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'x-goog-api-key': apiKey
		},
		signal,
		body: JSON.stringify({
			contents: [
				{
					parts: [
						{ text: PROMPT },
						{
							inlineData: {
								mimeType: 'image/png',
								data: base64
							}
						}
					]
				}
			]
		})
	});

	if (!response.ok) {
		const detail = await response.text().catch(() => '');
		throw new Error(`Gemini error (${response.status}): ${detail.trim() || response.statusText}`);
	}

	const payload = (await response.json()) as {
		candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
	};
	return (
		payload.candidates?.[0]?.content?.parts
			?.map((p) => p.text ?? '')
			.join('')
			.trim() ?? ''
	);
}

async function recognizeWithOpenAi(
	input: OcrInput,
	config: ByokOcrConfig,
	fetchImpl: typeof fetch,
	signal?: AbortSignal
): Promise<string> {
	const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
	const url = `${base}/chat/completions`;
	const apiKey = config.apiKey.trim();
	const dataUrl = await resolveOcrImageDataUrl(input, signal);

	const response = await fetchImpl(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${apiKey}`
		},
		signal,
		body: JSON.stringify({
			model: config.model,
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: PROMPT },
						{ type: 'image_url', image_url: { url: dataUrl } }
					]
				}
			]
		})
	});

	if (!response.ok) {
		const detail = await response.text().catch(() => '');
		throw new Error(`OpenAI error (${response.status}): ${detail.trim() || response.statusText}`);
	}

	const payload = (await response.json()) as {
		choices?: Array<{ message?: { content?: string } }>;
	};
	return payload.choices?.[0]?.message?.content ?? '';
}

export function createByokOcrProvider(
	getConfig: () => ByokOcrConfig,
	fetchImpl: typeof fetch = fetch
): OcrProvider {
	return {
		id: 'byok',
		label: 'BYOK (Gemini / OpenAI)',
		async recognize(
			input: OcrInput,
			signalOrOptions?: AbortSignal | OcrRecognizeOptions
		): Promise<OcrResult> {
			const signal =
				signalOrOptions instanceof AbortSignal ? signalOrOptions : signalOrOptions?.signal;
			const onProgress =
				signalOrOptions instanceof AbortSignal ? undefined : signalOrOptions?.onProgress;

			const config = getConfig();
			if (!config.apiKey.trim()) {
				throw new Error(
					'No API key configured. Click the settings icon next to the provider selector to add your Gemini or OpenAI API key (stored only in your browser).'
				);
			}

			const start = performance.now();
			onProgress?.({
				status: 'recognizing',
				message: `Recognizing with ${config.vendor === 'gemini' ? 'Gemini' : 'OpenAI'} (${config.model})…`
			});

			const rawText =
				config.vendor === 'gemini'
					? await recognizeWithGemini(input, config, fetchImpl, signal)
					: await recognizeWithOpenAi(input, config, fetchImpl, signal);

			const durationMs = Math.round(performance.now() - start);
			return {
				latex: cleanLatexOutput(rawText),
				rawText,
				providerId: 'byok',
				durationMs,
				note: `${config.vendor === 'gemini' ? 'Gemini' : 'OpenAI'} · ${config.model} · ${durationMs}ms`
			};
		}
	};
}
