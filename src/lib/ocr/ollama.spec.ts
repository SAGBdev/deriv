import { describe, expect, it, vi } from 'vitest';
import { createOllamaOcrProvider } from './ollama';

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	base64: 'cG5n',
	dataUrl: 'data:image/png;base64,cG5n',
	width: 120,
	height: 60
};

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

	it('returns a helpful OLLAMA_ORIGINS error when fetch fails', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
		const provider = createOllamaOcrProvider(
			() => ({ baseUrl: 'http://localhost:11434', model: 'qwen2.5vl' }),
			fakeFetch
		);

		await expect(provider.recognize(dummyInput)).rejects.toThrow(/OLLAMA_ORIGINS/);
	});
});
