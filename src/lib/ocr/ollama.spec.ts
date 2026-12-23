import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOllamaOcrProvider, getOllamaOriginExample, OLLAMA_ORIGIN_FALLBACK } from './ollama';

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	base64: 'cG5n',
	dataUrl: 'data:image/png;base64,cG5n',
	width: 120,
	height: 60
};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('getOllamaOriginExample', () => {
	it('returns http/https origins directly and falls back for missing or opaque origins', () => {
		expect(getOllamaOriginExample({ origin: 'http://localhost:5173' })).toBe(
			'http://localhost:5173'
		);
		expect(getOllamaOriginExample({ origin: 'https://deriv.app' })).toBe('https://deriv.app');
		expect(getOllamaOriginExample({ origin: 'null' })).toBe(OLLAMA_ORIGIN_FALLBACK);
		expect(getOllamaOriginExample(undefined)).toBe(OLLAMA_ORIGIN_FALLBACK);
		expect(getOllamaOriginExample(null)).toBe(OLLAMA_ORIGIN_FALLBACK);
	});
});

describe('createOllamaOcrProvider', () => {
	it('posts base64 image to Ollama /api/chat and cleans LaTeX output', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(JSON.stringify({ message: { content: '```latex\n\\alpha + \\beta\n```' } }), {
				status: 200
			})
		);

		const provider = createOllamaOcrProvider(
			() => ({ baseUrl: 'http://localhost:11434/', model: 'qwen2.5vl' }),
			fakeFetch
		);

		const result = await provider.recognize(dummyInput);
		expect(fakeFetch).toHaveBeenCalledWith(
			'http://localhost:11434/api/chat',
			expect.objectContaining({ method: 'POST' })
		);
		expect(result.latex).toBe('\\alpha + \\beta');
		expect(result.providerId).toBe('ollama');
	});

	it('derives base64 lazily when only input.blob is provided', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(JSON.stringify({ message: { content: 'a^2 + b^2 = c^2' } }), {
				status: 200
			})
		);

		const provider = createOllamaOcrProvider(
			() => ({ baseUrl: 'http://localhost:11434', model: 'qwen2.5vl' }),
			fakeFetch
		);

		const blobOnlyInput = {
			blob: new Blob(['png'], { type: 'image/png' }),
			width: 120,
			height: 60
		};

		const result = await provider.recognize(blobOnlyInput);
		expect(result.latex).toBe('a^2 + b^2 = c^2');

		const [, capturedInit] = fakeFetch.mock.calls[0];
		if (typeof capturedInit?.body !== 'string') {
			throw new Error('Expected JSON string request body');
		}
		const body = JSON.parse(capturedInit.body) as {
			messages: Array<{ images?: string[] }>;
		};
		expect(body.messages[0].images).toEqual(['cG5n']);
	});

	it('returns a scoped OLLAMA_ORIGINS error without wildcard when fetch fails', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
		const provider = createOllamaOcrProvider(
			() => ({ baseUrl: 'http://localhost:11434', model: 'qwen2.5vl' }),
			fakeFetch
		);

		// Non-browser fallback (location undefined in Node)
		let caughtFallback: unknown;
		try {
			await provider.recognize(dummyInput);
		} catch (err) {
			caughtFallback = err;
		}
		expect(caughtFallback).toBeInstanceOf(Error);
		const fallbackMsg = (caughtFallback as Error).message;
		expect(fallbackMsg).toContain(`OLLAMA_ORIGINS="${OLLAMA_ORIGIN_FALLBACK}"`);
		expect(fallbackMsg).not.toContain('OLLAMA_ORIGINS="*"');

		// Browser-like location.origin
		vi.stubGlobal('location', { origin: 'https://deriv.example' });
		let caughtBrowser: unknown;
		try {
			await provider.recognize(dummyInput);
		} catch (err) {
			caughtBrowser = err;
		}
		expect(caughtBrowser).toBeInstanceOf(Error);
		const browserMsg = (caughtBrowser as Error).message;
		expect(browserMsg).toContain('OLLAMA_ORIGINS="https://deriv.example"');
		expect(browserMsg).not.toContain('OLLAMA_ORIGINS="*"');
	});

	it('rejects malformed Ollama JSON payloads and formats non-OK HTTP errors', async () => {
		const malformedFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(
				new Response(JSON.stringify({ message: { content: 42 } }), { status: 200 })
			);
		const provider = createOllamaOcrProvider(
			() => ({ baseUrl: 'http://localhost:11434', model: 'qwen2.5vl' }),
			malformedFetch
		);

		await expect(provider.recognize(dummyInput)).rejects.toThrow(
			/Ollama returned an unexpected response shape/
		);

		const notFoundFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response('model not found', { status: 404 }));
		const failingProvider = createOllamaOcrProvider(
			() => ({ baseUrl: 'http://localhost:11434', model: 'qwen2.5vl' }),
			notFoundFetch
		);

		await expect(failingProvider.recognize(dummyInput)).rejects.toThrow(
			'Ollama error (404): model not found. Check that model "qwen2.5vl" is pulled.'
		);
	});

	it('trims whitespace-only baseUrl and model and falls back to defaults', async () => {
		const fakeFetch = vi
			.fn<typeof fetch>()
			.mockResolvedValue(
				new Response(JSON.stringify({ message: { content: 'x' } }), { status: 200 })
			);
		const provider = createOllamaOcrProvider(() => ({ baseUrl: '   ', model: '  ' }), fakeFetch);

		await provider.recognize(dummyInput);

		const [url, init] = fakeFetch.mock.calls[0];
		expect(url).toBe('http://localhost:11434/api/chat');
		if (typeof init?.body !== 'string') throw new Error('Expected JSON string body');
		expect(JSON.parse(init.body)).toMatchObject({ model: 'qwen2.5vl' });
	});
});
