import { describe, expect, it, vi } from 'vitest';
import { normalizeRecognizeOptions, runOcrProvider } from './provider-runner';

describe('provider-runner', () => {
	it('normalizes undefined, AbortSignal, and OcrRecognizeOptions', () => {
		expect(normalizeRecognizeOptions(undefined)).toEqual({});

		const controller = new AbortController();
		expect(normalizeRecognizeOptions(controller.signal)).toEqual({ signal: controller.signal });

		const onProgress = vi.fn();
		const opts = {
			signal: controller.signal,
			onProgress,
			selection: { providerId: 'ollama' as const }
		};
		expect(normalizeRecognizeOptions(opts)).toBe(opts);
	});

	it('rejects immediately with AbortError when signal is already aborted', async () => {
		const controller = new AbortController();
		controller.abort();
		const execute = vi.fn();

		await expect(runOcrProvider('ollama', controller.signal, execute)).rejects.toMatchObject({
			name: 'AbortError'
		});
		expect(execute).not.toHaveBeenCalled();
	});

	it('measures duration, cleans LaTeX, and supports dynamic note formatting', async () => {
		const result = await runOcrProvider('ollama', undefined, () =>
			Promise.resolve({
				rawText: '$$x^2 + 1$$',
				note: (durationMs) => `done in ${durationMs}ms`
			})
		);

		expect(result.providerId).toBe('ollama');
		expect(result.rawText).toBe('$$x^2 + 1$$');
		expect(result.latex).toBe('x^2 + 1');
		expect(result.durationMs).toBeGreaterThanOrEqual(0);
		expect(result.note).toBe(`done in ${result.durationMs}ms`);
	});
});
