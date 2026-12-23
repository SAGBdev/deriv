import { describe, expect, it, vi } from 'vitest';
import { createByokOcrProvider, type ByokOcrConfig } from './byok';

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	base64: 'cG5n',
	dataUrl: 'data:image/png;base64,cG5n',
	width: 120,
	height: 60
};

const blobOnlyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	width: 120,
	height: 60
};

function mockJsonFetch(payload: unknown, status = 200) {
	return vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(payload), { status }));
}

function makeProvider(config: ByokOcrConfig, fakeFetch: typeof fetch) {
	return createByokOcrProvider(() => config, fakeFetch);
}

function getRequestBody<T>(fakeFetch: ReturnType<typeof vi.fn<typeof fetch>>): T {
	const [, capturedInit] = fakeFetch.mock.calls[0];
	if (typeof capturedInit?.body !== 'string') {
		throw new Error('Expected JSON string request body');
	}
	return JSON.parse(capturedInit.body) as T;
}

describe('createByokOcrProvider', () => {
	it('fails fast with a helpful error when API key is missing', async () => {
		const provider = makeProvider(
			{ vendor: 'gemini', apiKey: '', model: 'gemini-2.5-flash' },
			vi.fn<typeof fetch>()
		);

		await expect(provider.recognize(dummyInput)).rejects.toThrow(/No API key configured/);
	});

	it('calls Gemini generateContent with x-goog-api-key header and cleans LaTeX output', async () => {
		const fakeFetch = mockJsonFetch({
			candidates: [{ content: { parts: [{ text: '$$E = mc^2$$' }] } }]
		});
		const provider = makeProvider(
			{
				vendor: 'gemini',
				apiKey: '  INERT_GEMINI_KEY_MARKER_12345  ',
				model: 'gemini-2.5-flash'
			},
			fakeFetch
		);

		const result = await provider.recognize(dummyInput);
		expect(fakeFetch).toHaveBeenCalledTimes(1);

		const [capturedUrl, capturedInit] = fakeFetch.mock.calls[0];
		const urlString =
			typeof capturedUrl === 'string'
				? capturedUrl
				: capturedUrl instanceof URL
					? capturedUrl.href
					: capturedUrl.url;
		expect(urlString).toBe(
			'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
		);
		expect(urlString).not.toContain('key=');
		expect(urlString).not.toContain('INERT_GEMINI_KEY_MARKER_12345');

		const headers = new Headers(capturedInit?.headers);
		expect(headers.get('x-goog-api-key')).toBe('INERT_GEMINI_KEY_MARKER_12345');
		expect(headers.get('content-type')).toBe('application/json');

		expect(result.latex).toBe('E = mc^2');
		expect(result.providerId).toBe('byok');
		expect(result.note).toContain('Gemini');
	});

	it('calls OpenAI chat completions and cleans LaTeX output', async () => {
		const fakeFetch = mockJsonFetch({
			choices: [{ message: { content: '\\[\\frac{dy}{dx} = 2x\\]' } }]
		});
		const provider = makeProvider(
			{ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' },
			fakeFetch
		);

		const result = await provider.recognize(dummyInput);
		expect(result.latex).toBe('\\frac{dy}{dx} = 2x');
		expect(result.note).toContain('OpenAI');
	});

	it('derives base64 lazily for Gemini when only input.blob is provided', async () => {
		const fakeFetch = mockJsonFetch({
			candidates: [{ content: { parts: [{ text: 'x^2' }] } }]
		});
		const provider = makeProvider(
			{ vendor: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' },
			fakeFetch
		);

		const result = await provider.recognize(blobOnlyInput);
		expect(result.latex).toBe('x^2');

		const body = getRequestBody<{
			contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string } }> }>;
		}>(fakeFetch);
		expect(body.contents[0].parts[1].inlineData).toEqual({
			mimeType: 'image/png',
			data: 'cG5n'
		});
	});

	it('derives dataUrl lazily for OpenAI when only input.blob is provided', async () => {
		const fakeFetch = mockJsonFetch({
			choices: [{ message: { content: 'y = mx + b' } }]
		});
		const provider = makeProvider(
			{ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' },
			fakeFetch
		);

		const result = await provider.recognize(blobOnlyInput);
		expect(result.latex).toBe('y = mx + b');

		const body = getRequestBody<{
			messages: Array<{ content: Array<{ image_url?: { url: string } }> }>;
		}>(fakeFetch);
		expect(body.messages[0].content[1].image_url?.url).toBe('data:image/png;base64,cG5n');
	});

	it('respects AbortSignal before lazy blob encoding', async () => {
		const fakeFetch = vi.fn<typeof fetch>();
		const provider = makeProvider(
			{ vendor: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' },
			fakeFetch
		);

		const controller = new AbortController();
		controller.abort();

		await expect(
			provider.recognize(
				{ blob: new Blob(['png'], { type: 'image/png' }), width: 10, height: 10 },
				controller.signal
			)
		).rejects.toMatchObject({ name: 'AbortError' });
		expect(fakeFetch).not.toHaveBeenCalled();
	});

	it.each([
		{
			vendor: 'gemini' as const,
			model: 'gemini-2.5-flash',
			payload: { candidates: 'not-an-array' },
			error: /Gemini returned an unexpected response shape/
		},
		{
			vendor: 'openai' as const,
			model: 'gpt-4o-mini',
			payload: { unexpected: true },
			error: /OpenAI returned an unexpected response shape/
		}
	])('rejects malformed $vendor JSON payloads', async ({ vendor, model, payload, error }) => {
		const provider = makeProvider({ vendor, apiKey: 'test-key', model }, mockJsonFetch(payload));
		await expect(provider.recognize(dummyInput)).rejects.toThrow(error);
	});

	it('surfaces non-OK HTTP errors', async () => {
		const errorFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response('invalid api key', { status: 401 }));
		const provider = makeProvider(
			{ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' },
			errorFetch
		);
		await expect(provider.recognize(dummyInput)).rejects.toThrow(
			'OpenAI error (401): invalid api key'
		);
	});

	it('forwards JPEG mimeType to Gemini and falls back to default model when blank/whitespace', async () => {
		const fakeFetch = mockJsonFetch({
			candidates: [{ content: { parts: [{ text: 'x^2' }] } }]
		});
		const provider = makeProvider(
			{ vendor: 'gemini', apiKey: 'test-key', model: '   ' },
			fakeFetch
		);

		await provider.recognize({
			blob: new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
			base64: 'anBlZw==',
			width: 100,
			height: 60
		});

		const [url] = fakeFetch.mock.calls[0];
		expect(url).toContain('/v1beta/models/gemini-2.5-flash:generateContent');
		const body = getRequestBody<{
			contents: Array<{ parts: Array<{ inlineData?: { mimeType: string } }> }>;
		}>(fakeFetch);
		expect(body.contents[0].parts[1].inlineData?.mimeType).toBe('image/jpeg');
	});
});
