import { describe, expect, it, vi } from 'vitest';
import { formatForLlm } from '#lib/latex/format.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import { resetToast, toastStore } from '#lib/ui/toast.svelte.ts';
import { SimpleOcrController } from './controller.svelte.ts';

function makeBlob(label = 'img'): Blob {
	return new Blob([label], { type: 'image/png' });
}

function createDeferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe('SimpleOcrController', () => {
	it('stages and cancels images while revoking object URLs cleanly', () => {
		let urlCounter = 0;
		const createdUrls: string[] = [];
		const revokedUrls: string[] = [];

		const controller = new SimpleOcrController({
			recognizeWithModel: vi.fn(),
			getModelLabel: () => 'Fake OCR',
			prepareImage: (blob) =>
				Promise.resolve({
					input: { blob, width: 640, height: 360 },
					wasCropped: false
				}),
			createObjectUrl: () => {
				const url = `blob:mock-${++urlCounter}`;
				createdUrls.push(url);
				return url;
			},
			revokeObjectUrl: (url) => {
				revokedUrls.push(url);
			}
		});

		controller.stageBlob(makeBlob('first'));
		expect(controller.staged).not.toBeNull();
		expect(controller.staged?.objectUrl).toBe('blob:mock-1');

		controller.cancelStaged();
		expect(controller.staged).toBeNull();
		expect(revokedUrls).toEqual(['blob:mock-1']);
		expect(createdUrls).toEqual(['blob:mock-1']);
	});

	it('runs OCR through progress and done states, copies formatForLlm and raw LaTeX', async () => {
		const deferred = createDeferred<OcrResult>();
		let capturedOptions: OcrRecognizeOptions | undefined;
		const copiedTexts: string[] = [];
		const revokedUrls: string[] = [];
		let urlCounter = 0;

		const controller = new SimpleOcrController({
			recognizeWithModel: (_input: OcrInput, _override: OcrModelSelection | null, options) => {
				capturedOptions = options;
				return deferred.promise;
			},
			getModelLabel: () => 'Fake OCR',
			prepareImage: (blob, crop) =>
				Promise.resolve({
					input: { blob, width: crop ? 200 : 400, height: crop ? 100 : 200 },
					wasCropped: crop !== null
				}),
			createObjectUrl: () => `blob:test-${++urlCounter}`,
			revokeObjectUrl: (url) => revokedUrls.push(url),
			writeClipboard: (text) => {
				copiedTexts.push(text);
				return Promise.resolve();
			},
			createId: () => 'turn-1'
		});

		controller.stageBlob(makeBlob('eq'));
		const turn = await controller.confirmStaged({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, null);
		expect(turn).not.toBeNull();
		expect(controller.staged).toBeNull();
		// Staged preview URL was revoked on confirm
		expect(revokedUrls).toEqual(['blob:test-1']);
		expect(controller.turns).toHaveLength(1);
		expect(controller.turns[0].status).toBe('running');
		expect(controller.turns[0].wasCropped).toBe(true);

		capturedOptions?.onProgress?.({
			status: 'recognizing',
			progress: 50,
			message: 'Decoding tokens…'
		});
		expect(controller.turns[0].progress?.message).toBe('Decoding tokens…');
		expect(controller.turns[0].progress?.progress).toBe(50);

		deferred.resolve({
			latex: 'x^2 + 1',
			rawText: '$$x^2 + 1$$',
			providerId: 'onnx-worker',
			durationMs: 95
		});
		await Promise.resolve();
		await Promise.resolve();

		expect(controller.turns[0].status).toBe('done');
		expect(controller.turns[0].latex).toBe('x^2 + 1');
		expect(controller.turns[0].durationMs).toBe(95);

		const copiedLlm = await controller.copyTurn('turn-1', 'llm');
		expect(copiedLlm).toBe(true);
		expect(copiedTexts[0]).toBe(formatForLlm('x^2 + 1'));

		const copiedRaw = await controller.copyTurn('turn-1', 'raw');
		expect(copiedRaw).toBe(true);
		expect(copiedTexts[1]).toBe('x^2 + 1');

		controller.dispose();
		expect(revokedUrls).toEqual(['blob:test-1', 'blob:test-2']);
	});

	it('aborts in-flight OCR on cancel, rerun, delete, and clear while revoking URLs', async () => {
		const signals: AbortSignal[] = [];
		const revokedUrls: string[] = [];
		let urlCounter = 0;
		let idCounter = 0;

		const controller = new SimpleOcrController({
			recognizeWithModel: (_input, _override, options) => {
				if (options?.signal) signals.push(options.signal);
				return new Promise<OcrResult>((_resolve, reject) => {
					options?.signal?.addEventListener('abort', () => {
						reject(new DOMException('Aborted', 'AbortError'));
					});
				});
			},
			getModelLabel: (override) => (override?.providerId === 'ollama' ? 'Ollama' : 'BYOK'),
			prepareImage: (blob) =>
				Promise.resolve({
					input: { blob, width: 300, height: 150 },
					wasCropped: false
				}),
			createObjectUrl: () => `blob:abort-${++urlCounter}`,
			revokeObjectUrl: (url) => revokedUrls.push(url),
			createId: () => `turn-${++idCounter}`
		});

		// Turn 1: rerun aborts previous run, then cancel aborts rerun, then delete revokes URL
		controller.stageBlob(makeBlob('a'));
		await controller.confirmStaged(null, { providerId: 'byok' });
		expect(signals).toHaveLength(1);
		expect(signals[0].aborted).toBe(false);

		controller.rerunTurn('turn-1', { providerId: 'ollama' });
		expect(signals[0].aborted).toBe(true);
		expect(signals).toHaveLength(2);
		expect(controller.turns[0].modelLabel).toBe('Ollama');

		controller.cancelTurn('turn-1');
		expect(signals[1].aborted).toBe(true);
		expect(controller.turns[0].status).toBe('cancelled');

		controller.deleteTurn('turn-1');
		expect(controller.turns).toHaveLength(0);
		expect(revokedUrls).toContain('blob:abort-2');

		// Turn 2: clear aborts in-flight run and revokes URL
		controller.stageBlob(makeBlob('b'));
		await controller.confirmStaged(null, { providerId: 'byok' });
		expect(signals).toHaveLength(3);
		expect(signals[2].aborted).toBe(false);

		controller.clear();
		expect(signals[2].aborted).toBe(true);
		expect(controller.turns).toHaveLength(0);
		expect(revokedUrls).toContain('blob:abort-4');
	});

	it('captures provider errors cleanly on turn state', async () => {
		const controller = new SimpleOcrController({
			recognizeWithModel: () => Promise.reject(new Error('Missing API key')),
			getModelLabel: () => 'Gemini',
			prepareImage: (blob) =>
				Promise.resolve({
					input: { blob, width: 200, height: 100 },
					wasCropped: false
				}),
			createObjectUrl: () => 'blob:err',
			revokeObjectUrl: vi.fn(),
			createId: () => 'turn-err'
		});

		controller.stageBlob(makeBlob('err'));
		await controller.confirmStaged(null, { providerId: 'byok' });
		await vi.waitFor(() => {
			expect(controller.turns[0].status).toBe('error');
		});
		expect(controller.turns[0].error).toBe('Missing API key');
	});

	it('defers dimension discovery to preview onload without upfront decode and passes knownDimensions to prepareImage', async () => {
		const createImageBitmapSpy = vi.fn();
		vi.stubGlobal('createImageBitmap', createImageBitmapSpy);
		const prepareImage = vi.fn(
			(blob: Blob, _crop: unknown, knownDimensions?: { width: number; height: number }) =>
				Promise.resolve({
					input: {
						blob,
						width: knownDimensions?.width ?? 100,
						height: knownDimensions?.height ?? 100
					},
					wasCropped: false
				})
		);
		const revokedUrls: string[] = [];
		let urlCounter = 0;

		const controller = new SimpleOcrController({
			recognizeWithModel: () =>
				Promise.resolve({
					latex: 'a + b',
					rawText: 'a + b',
					providerId: 'onnx-worker',
					durationMs: 10
				}),
			getModelLabel: () => 'Fake OCR',
			prepareImage,
			createObjectUrl: () => `blob:lazy-${++urlCounter}`,
			revokeObjectUrl: (url) => revokedUrls.push(url),
			createId: () => 'turn-lazy'
		});

		try {
			controller.stageBlob(makeBlob('lazy'));
			expect(createImageBitmapSpy).not.toHaveBeenCalled();
			expect(controller.staged).not.toBeNull();
			expect(controller.staged?.width).toBe(0);
			expect(controller.staged?.height).toBe(0);

			controller.setStagedDimensions(800, 600);
			expect(controller.staged?.width).toBe(800);
			expect(controller.staged?.height).toBe(600);

			await controller.confirmStaged(null, { providerId: 'byok' });
			expect(prepareImage).toHaveBeenCalledWith(expect.any(Blob), null, {
				width: 800,
				height: 600
			});

			// Also verify failStagedImage cancels staged image and shows error toast
			controller.stageBlob(makeBlob('bad'));
			controller.failStagedImage();
			expect(controller.staged).toBeNull();
			expect(controller.toastMessage).toBe('Could not read that image');
			expect(revokedUrls).toContain('blob:lazy-3');
		} finally {
			controller.dispose();
			vi.unstubAllGlobals();
		}
	});

	it('ignores stale confirmStaged results after cancel, re-stage, or dispose', async () => {
		const deferred = createDeferred<{ input: OcrInput; wasCropped: boolean }>();
		const recognizeWithModel = vi.fn();
		const createdUrls: string[] = [];
		const revokedUrls: string[] = [];
		let urlCounter = 0;

		const controller = new SimpleOcrController({
			recognizeWithModel,
			getModelLabel: () => 'Fake OCR',
			prepareImage: () => deferred.promise,
			createObjectUrl: () => {
				const url = `blob:race-${++urlCounter}`;
				createdUrls.push(url);
				return url;
			},
			revokeObjectUrl: (url) => revokedUrls.push(url)
		});

		// Replace staged image while prepareImage is still in flight
		controller.stageBlob(makeBlob('old'));
		const confirmPromise = controller.confirmStaged(null, null);
		controller.stageBlob(makeBlob('new'));
		expect(revokedUrls).toEqual(['blob:race-1']);
		expect(controller.staged?.objectUrl).toBe('blob:race-2');

		deferred.resolve({
			input: { blob: makeBlob('prepared'), width: 100, height: 100 },
			wasCropped: false
		});
		await expect(confirmPromise).resolves.toBeNull();
		expect(controller.staged?.objectUrl).toBe('blob:race-2');
		expect(controller.turns).toHaveLength(0);
		expect(recognizeWithModel).not.toHaveBeenCalled();

		// Also verify dispose prevents zombie turn creation
		const deferred2 = createDeferred<{ input: OcrInput; wasCropped: boolean }>();
		const controller2 = new SimpleOcrController({
			recognizeWithModel,
			getModelLabel: () => 'Fake OCR',
			prepareImage: () => deferred2.promise,
			createObjectUrl: () => `blob:dispose-${++urlCounter}`,
			revokeObjectUrl: (url) => revokedUrls.push(url)
		});
		controller2.stageBlob(makeBlob('d'));
		const confirm2 = controller2.confirmStaged(null, null);
		controller2.dispose();
		deferred2.resolve({
			input: { blob: makeBlob('prepared2'), width: 100, height: 100 },
			wasCropped: false
		});
		await expect(confirm2).resolves.toBeNull();
		expect(controller2.turns).toHaveLength(0);
		expect(recognizeWithModel).not.toHaveBeenCalled();
	});

	it('classifies image and clipboard errors as error toasts and copy feedback as status toasts', async () => {
		resetToast();
		let failClipboard = false;
		const controller = new SimpleOcrController({
			recognizeWithModel: () =>
				Promise.resolve({
					latex: 'x^2',
					rawText: 'x^2',
					providerId: 'onnx-worker',
					durationMs: 10
				}),
			getModelLabel: () => 'Fake OCR',
			prepareImage: () => Promise.reject(new Error('Image decode failed')),
			createObjectUrl: () => 'blob:toast-test',
			revokeObjectUrl: () => {},
			writeClipboard: () =>
				failClipboard ? Promise.reject(new Error('denied')) : Promise.resolve(),
			createId: () => 'turn-toast'
		});

		try {
			controller.stageBlob(makeBlob('bad'));
			controller.failStagedImage();
			expect(toastStore.message).toBe('Could not read that image');
			expect(toastStore.tone).toBe('error');

			controller.stageBlob(makeBlob('bad-prep'));
			await controller.confirmStaged(null, null);
			expect(toastStore.message).toBe('Image decode failed');
			expect(toastStore.tone).toBe('error');

			controller.turns.push({
				id: 'turn-toast',
				imageUrl: 'blob:toast-test',
				input: { blob: makeBlob('ok'), width: 100, height: 40 },
				wasCropped: false,
				modelOverride: null,
				modelLabel: 'Fake OCR',
				status: 'done',
				progress: null,
				latex: 'x^2',
				durationMs: 10,
				error: null,
				copiedMode: null
			});

			await controller.copyTurn('turn-toast', 'raw');
			expect(toastStore.message).toBe('Copied raw LaTeX');
			expect(toastStore.tone).toBe('status');

			failClipboard = true;
			await controller.copyTurn('turn-toast', 'raw');
			expect(toastStore.message).toBe('Clipboard access blocked');
			expect(toastStore.tone).toBe('error');
		} finally {
			controller.dispose();
			resetToast();
		}
	});

	it('marks turn as error when aborted externally (not by turn cancel)', async () => {
		const controller = new SimpleOcrController({
			recognizeWithModel: () =>
				Promise.reject(new DOMException('ONNX worker disposed.', 'AbortError')),
			getModelLabel: () => 'ONNX',
			prepareImage: (blob) =>
				Promise.resolve({
					input: { blob, width: 100, height: 40 },
					wasCropped: false
				}),
			createObjectUrl: () => 'blob:ext-abort',
			revokeObjectUrl: () => {},
			createId: () => 'turn-ext'
		});

		controller.stageBlob(makeBlob('eq'));
		await controller.confirmStaged(null, null);
		await vi.waitFor(() => {
			expect(controller.turns[0].status).toBe('error');
		});
		expect(controller.turns[0].error).toBe('OCR was interrupted. Rerun to try again.');
		controller.dispose();
	});
});
