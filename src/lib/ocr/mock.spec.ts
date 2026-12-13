import { describe, expect, it } from 'vitest';
import { createMockOcrProvider } from './mock';

const dummyInput = {
	blob: new Blob(['fake'], { type: 'image/png' }),
	base64: 'ZmFrZQ==',
	dataUrl: 'data:image/png;base64,ZmFrZQ==',
	width: 120,
	height: 60
};

describe('createMockOcrProvider', () => {
	it('returns cleaned latex and mock metadata', async () => {
		const provider = createMockOcrProvider({ delayMs: 0, sampleLatex: 'a + b = c' });
		const result = await provider.recognize(dummyInput);

		expect(provider.id).toBe('mock');
		expect(result.providerId).toBe('mock');
		expect(result.latex).toBe('a + b = c');
		expect(result.note).toContain('120×60px');
	});

	it('rejects with AbortError when aborted', async () => {
		const provider = createMockOcrProvider({ delayMs: 50 });
		const controller = new AbortController();
		controller.abort();

		await expect(provider.recognize(dummyInput, controller.signal)).rejects.toMatchObject({
			name: 'AbortError'
		});
	});
});
