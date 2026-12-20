import { isRecord, parseJsonResponse } from './http';
import { resolveOcrImageBase64, resolveOcrImageDataUrl } from './image-encoding';
import { runOcrProvider } from './provider-runner';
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

interface GeminiResponsePayload {
	candidates: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

interface OpenAiResponsePayload {
	choices: Array<{ message?: { content?: string | null } }>;
}

function isGeminiResponse(value: unknown): value is GeminiResponsePayload {
	if (!isRecord(value) || !Array.isArray(value.candidates)) return false;
	return value.candidates.every((candidate) => {
		if (!isRecord(candidate)) return false;
		if (candidate.content === undefined) return true;
		if (!isRecord(candidate.content)) return false;
		if (candidate.content.parts === undefined) return true;
		if (!Array.isArray(candidate.content.parts)) return false;
		return candidate.content.parts.every(
			(part) => isRecord(part) && (part.text === undefined || typeof part.text === 'string')
		);
	});
}

function isOpenAiResponse(value: unknown): value is OpenAiResponsePayload {
	if (!isRecord(value) || !Array.isArray(value.choices)) return false;
	return value.choices.every((choice) => {
		if (!isRecord(choice)) return false;
		if (choice.message === undefined) return true;
		if (!isRecord(choice.message)) return false;
		return (
			choice.message.content === undefined ||
			choice.message.content === null ||
			typeof choice.message.content === 'string'
		);
	});
}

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

	const payload = await parseJsonResponse(response, {
		providerName: 'Gemini',
		validate: isGeminiResponse
	});

	return (
		payload.candidates[0]?.content?.parts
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

	const payload = await parseJsonResponse(response, {
		providerName: 'OpenAI',
		validate: isOpenAiResponse
	});

	return payload.choices[0]?.message?.content ?? '';
}

export function createByokOcrProvider(
	getConfig: () => ByokOcrConfig,
	fetchImpl: typeof fetch = fetch
): OcrProvider {
	return {
		id: 'byok',
		label: 'BYOK (Gemini / OpenAI)',
		recognize(
			input: OcrInput,
			signalOrOptions?: AbortSignal | OcrRecognizeOptions
		): Promise<OcrResult> {
			return runOcrProvider('byok', signalOrOptions, async ({ signal, onProgress }) => {
				const config = getConfig();
				if (!config.apiKey.trim()) {
					throw new Error(
						'No API key configured. Click the settings icon next to the provider selector to add your Gemini or OpenAI API key (stored only in your browser).'
					);
				}

				const vendorName = config.vendor === 'gemini' ? 'Gemini' : 'OpenAI';
				onProgress?.({
					status: 'recognizing',
					message: `Recognizing with ${vendorName} (${config.model})…`
				});

				const rawText =
					config.vendor === 'gemini'
						? await recognizeWithGemini(input, config, fetchImpl, signal)
						: await recognizeWithOpenAi(input, config, fetchImpl, signal);

				return {
					rawText,
					note: (durationMs) => `${vendorName} · ${config.model} · ${durationMs}ms`
				};
			});
		}
	};
}
