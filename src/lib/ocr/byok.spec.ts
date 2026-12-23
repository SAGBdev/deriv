import { describe, expect, it, vi } from 'vitest';
import { createByokOcrProvider } from './byok';

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	base64: 'cG5n',
	dataUrl: 'data:image/png;base64,cG5n',
	width: 120,
	height: 60
};

describe('createByokOcrProvider', () => {
	it('fails fast with a helpful error when API key is missing', async () => {
		const provider = createByokOcrProvider(() => ({
			vendor: 'gemini',
			apiKey: '',
			model: 'gemini-2.5-flash'
		}));

		await expect(provider.recognize(dummyInput)).rejects.toThrow(/No API key configured/);
	});

	it('calls Gemini generateContent with x-goog-api-key header and cleans LaTeX output', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					candidates: [{ content: { parts: [{ text: '$$E = mc^2$$' }] } }]
				}),
				{ status: 200 }
			)
		);

		const provider = createByokOcrProvider(
			() => ({
				vendor: 'gemini',
				apiKey: '  INERT_GEMINI_KEY_MARKER_12345  ',
				model: 'gemini-2.5-flash'
			}),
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
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: '\\[\\frac{dy}{dx} = 2x\\]' } }]
				}),
				{ status: 200 }
			)
		);

		const provider = createByokOcrProvider(
			() => ({ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' }),
			fakeFetch
		);

		const result = await provider.recognize(dummyInput);
		expect(result.latex).toBe('\\frac{dy}{dx} = 2x');
		expect(result.note).toContain('OpenAI');
	});

	it('derives base64 lazily for Gemini when only input.blob is provided', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					candidates: [{ content: { parts: [{ text: 'x^2' }] } }]
				}),
				{ status: 200 }
			)
		);

		const provider = createByokOcrProvider(
			() => ({ vendor: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' }),
			fakeFetch
		);

		const blobOnlyInput = {
			blob: new Blob(['png'], { type: 'image/png' }),
			width: 120,
			height: 60
		};

		const result = await provider.recognize(blobOnlyInput);
		expect(result.latex).toBe('x^2');

		const [, capturedInit] = fakeFetch.mock.calls[0];
		if (typeof capturedInit?.body !== 'string') {
			throw new Error('Expected JSON string request body');
		}
		const body = JSON.parse(capturedInit.body) as {
			contents: Array<{ parts: Array<{ inlineData?: { mimeType: string; data: string } }> }>;
		};
		expect(body.contents[0].parts[1].inlineData).toEqual({
			mimeType: 'image/png',
			data: 'cG5n'
		});
	});

	it('derives dataUrl lazily for OpenAI when only input.blob is provided', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: 'y = mx + b' } }]
				}),
				{ status: 200 }
			)
		);

		const provider = createByokOcrProvider(
			() => ({ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' }),
			fakeFetch
		);

		const blobOnlyInput = {
			blob: new Blob(['png'], { type: 'image/png' }),
			width: 120,
			height: 60
		};

		const result = await provider.recognize(blobOnlyInput);
		expect(result.latex).toBe('y = mx + b');

		const [, capturedInit] = fakeFetch.mock.calls[0];
		if (typeof capturedInit?.body !== 'string') {
			throw new Error('Expected JSON string request body');
		}
		const body = JSON.parse(capturedInit.body) as {
			messages: Array<{ content: Array<{ image_url?: { url: string } }> }>;
		};
		expect(body.messages[0].content[1].image_url?.url).toBe('data:image/png;base64,cG5n');
	});

	it('respects AbortSignal before lazy blob encoding', async () => {
		const fakeFetch = vi.fn<typeof fetch>();
		const provider = createByokOcrProvider(
			() => ({ vendor: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' }),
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

	it('rejects malformed Gemini and OpenAI JSON payloads and surfaces non-OK errors', async () => {
		const malformedGeminiFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(
				new Response(JSON.stringify({ candidates: 'not-an-array' }), { status: 200 })
			);
		const geminiProvider = createByokOcrProvider(
			() => ({ vendor: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' }),
			malformedGeminiFetch
		);
		await expect(geminiProvider.recognize(dummyInput)).rejects.toThrow(
			/Gemini returned an unexpected response shape/
		);

		const malformedOpenAiFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response(JSON.stringify({ unexpected: true }), { status: 200 }));
		const openAiProvider = createByokOcrProvider(
			() => ({ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' }),
			malformedOpenAiFetch
		);
		await expect(openAiProvider.recognize(dummyInput)).rejects.toThrow(
			/OpenAI returned an unexpected response shape/
		);

		const errorFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response('invalid api key', { status: 401 }));
		const failingProvider = createByokOcrProvider(
			() => ({ vendor: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' }),
			errorFetch
		);
		await expect(failingProvider.recognize(dummyInput)).rejects.toThrow(
			'OpenAI error (401): invalid api key'
		);
	});

	it('forwards JPEG mimeType to Gemini and falls back to default model when blank/whitespace', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					candidates: [{ content: { parts: [{ text: 'x^2' }] } }]
				}),
				{ status: 200 }
			)
		);
		const provider = createByokOcrProvider(
			() => ({ vendor: 'gemini', apiKey: 'test-key', model: '   ' }),
			fakeFetch
		);

		await provider.recognize({
			blob: new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
			base64: 'anBlZw==',
			width: 100,
			height: 60
		});

		const [url, init] = fakeFetch.mock.calls[0];
		expect(url).toContain('/v1beta/models/gemini-2.5-flash:generateContent');
		if (typeof init?.body !== 'string') throw new Error('Expected JSON string body');
		const body = JSON.parse(init.body) as {
			contents: Array<{ parts: Array<{ inlineData?: { mimeType: string } }> }>;
		};
		expect(body.contents[0].parts[1].inlineData?.mimeType).toBe('image/jpeg');
	});
});
