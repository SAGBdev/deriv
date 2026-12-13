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

	it('calls Gemini generateContent and cleans LaTeX output', async () => {
		const fakeFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					candidates: [{ content: { parts: [{ text: '$$E = mc^2$$' }] } }]
				}),
				{ status: 200 }
			)
		);

		const provider = createByokOcrProvider(
			() => ({ vendor: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' }),
			fakeFetch
		);

		const result = await provider.recognize(dummyInput);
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
});
