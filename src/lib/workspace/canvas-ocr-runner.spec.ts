import { describe, expect, it, vi } from 'vitest';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import { CanvasOcrRunner, type CanvasOcrRunnerDependencies } from './canvas-ocr-runner.ts';
import { createTestCaptureGroup } from './test-helpers.ts';
import type { CaptureGroup } from './types.ts';

function makeGroup(id: string): CaptureGroup {
	return createTestCaptureGroup(id, 0, 0, { latex: '', isRecognizing: true });
}

const FAKE_OCR_INPUT: OcrInput = {
	blob: new Blob(['png']),
	dataUrl: 'data:image/png;base64,AA==',
	width: 100,
	height: 60
};

function makeOcrResult(latex: string, note?: string): OcrResult {
	return {
		latex,
		rawText: latex,
		providerId: 'ollama',
		durationMs: 12,
		...(note ? { note } : {})
	};
}

function createRunner(
	getLiveGroup: () => CaptureGroup | undefined,
	overrides: Partial<CanvasOcrRunnerDependencies> = {}
) {
	const onCaptureSettled = vi.fn();
	const onPersistCaptures = vi.fn();
	const runner = new CanvasOcrRunner({
		exportRegion: () => Promise.resolve(FAKE_OCR_INPUT),
		recognizeWithModel: () => Promise.resolve(makeOcrResult('x')),
		getModelLabel: () => 'Ollama',
		getStrokes: () => [],
		getImages: () => [],
		startCaptureOcr: (id, modelLabel) => {
			const live = getLiveGroup();
			if (!live || live.id !== id) return undefined;
			live.isRecognizing = true;
			live.ocrError = null;
			live.ocrNote = null;
			live.ocrProgress = null;
			live.modelLabel = modelLabel;
			return live;
		},
		setCaptureOcrProgress: (id, progress) => {
			const live = getLiveGroup();
			if (!live || live.id !== id) return false;
			live.ocrProgress = progress;
			return true;
		},
		completeCaptureOcr: (id, result) => {
			const live = getLiveGroup();
			if (!live || live.id !== id) return false;
			live.latex = result.latex;
			live.ocrNote = result.note ?? null;
			live.ocrProgress = null;
			live.isRecognizing = false;
			return true;
		},
		failCaptureOcr: (id, errorMessage) => {
			const live = getLiveGroup();
			if (!live || live.id !== id) return false;
			live.ocrError = errorMessage;
			live.ocrProgress = null;
			live.isRecognizing = false;
			return true;
		},
		setCaptureModelOverride: (id, override) => {
			const live = getLiveGroup();
			if (!live || live.id !== id) return false;
			live.modelOverride = override;
			return true;
		},
		onCaptureSettled,
		onPersistCaptures,
		...overrides
	});
	return { runner, onCaptureSettled, onPersistCaptures };
}

describe('CanvasOcrRunner', () => {
	it('exports region, reports progress, updates group latex/note, and opens popover on success', async () => {
		const group = makeGroup('g1');
		const exportRegion = vi.fn(() => Promise.resolve(FAKE_OCR_INPUT));
		const recognizeWithModel = vi.fn(
			(
				_input: OcrInput,
				_override: OcrModelSelection | null,
				options?: OcrRecognizeOptions
			): Promise<OcrResult> => {
				options?.onProgress?.({ status: 'loading', message: 'Loading model', progress: 0.5 });
				expect(group.ocrProgress).toEqual({
					status: 'loading',
					message: 'Loading model',
					progress: 0.5
				});
				return Promise.resolve(makeOcrResult('x^2 + 1', 'confidence high'));
			}
		);

		const { runner, onCaptureSettled } = createRunner(() => group, {
			exportRegion,
			recognizeWithModel
		});

		await runner.runCaptureGroup(group);

		expect(exportRegion).toHaveBeenCalledTimes(1);
		expect(group.latex).toBe('x^2 + 1');
		expect(group.ocrNote).toBe('confidence high');
		expect(group.ocrError).toBeNull();
		expect(group.ocrProgress).toBeNull();
		expect(group.isRecognizing).toBe(false);
		expect(onCaptureSettled).toHaveBeenCalledWith('g1');
	});

	it('cancels in-flight recognition on abortCapture without overwriting group state', async () => {
		const group = makeGroup('g1');
		let receivedSignal: AbortSignal | undefined;
		let resolveRecognize!: (value: OcrResult) => void;

		const { runner, onCaptureSettled } = createRunner(() => group, {
			recognizeWithModel: (_input, _override, options) => {
				receivedSignal = options?.signal;
				return new Promise<OcrResult>((resolve) => {
					resolveRecognize = resolve;
				});
			}
		});

		const runPromise = runner.runCaptureGroup(group);
		await vi.waitFor(() => {
			expect(receivedSignal).toBeDefined();
		});

		runner.abortCapture('g1');
		expect(receivedSignal?.aborted).toBe(true);

		resolveRecognize(makeOcrResult('stale'));
		await runPromise;

		expect(group.latex).toBe('');
		expect(onCaptureSettled).not.toHaveBeenCalled();
	});

	it('records ocrError when recognition fails with a non-abort error', async () => {
		const group = makeGroup('g1');
		const { runner, onCaptureSettled } = createRunner(() => group, {
			recognizeWithModel: () => Promise.reject(new Error('Network offline'))
		});

		await runner.runCaptureGroup(group);

		expect(group.ocrError).toBe('Network offline');
		expect(group.isRecognizing).toBe(false);
		expect(onCaptureSettled).toHaveBeenCalledWith('g1');
	});

	it('records ocrError when aborted externally (e.g. provider disposed on switch)', async () => {
		const group = makeGroup('g1');
		const { runner, onCaptureSettled } = createRunner(() => group, {
			recognizeWithModel: () =>
				Promise.reject(new DOMException('ONNX worker disposed.', 'AbortError'))
		});

		await runner.runCaptureGroup(group);

		expect(group.ocrError).toBe('OCR was interrupted. Rerun to try again.');
		expect(group.isRecognizing).toBe(false);
		expect(onCaptureSettled).toHaveBeenCalledWith('g1');
	});

	it('updates modelOverride and persists captures without rerunning OCR on setCaptureModelOverride', () => {
		const group = makeGroup('g1');
		group.isRecognizing = false;
		group.latex = 'x^2';
		const recognizeWithModel = vi.fn(() => Promise.resolve(makeOcrResult('\\alpha')));
		const { runner, onPersistCaptures } = createRunner(() => group, {
			recognizeWithModel,
			getModelLabel: () => 'Custom Model'
		});

		runner.setCaptureModelOverride(group, { providerId: 'ollama' });

		expect(onPersistCaptures).toHaveBeenCalledTimes(1);
		expect(recognizeWithModel).not.toHaveBeenCalled();
		expect(group.modelOverride).toEqual({ providerId: 'ollama' });
		expect(group.isRecognizing).toBe(false);
		expect(group.latex).toBe('x^2');
	});

	it('ignores stale group object and writes OCR results to the live capture looked up by ID', async () => {
		const stale = makeGroup('g1');
		let live: CaptureGroup | undefined = stale;
		let resolveRecognize!: (value: OcrResult) => void;

		const { runner, onCaptureSettled } = createRunner(() => live, {
			recognizeWithModel: () =>
				new Promise<OcrResult>((resolve) => {
					resolveRecognize = resolve;
				})
		});

		const runPromise = runner.runCaptureGroup(stale);
		await vi.waitFor(() => {
			expect(resolveRecognize).toBeDefined();
		});
		// Simulate undo/restore replacing the group instance before OCR finishes
		live = undefined;
		resolveRecognize(makeOcrResult('x^3'));
		await runPromise;

		expect(stale.latex).toBe('');
		expect(stale.isRecognizing).toBe(true);
		expect(onCaptureSettled).not.toHaveBeenCalled();
	});
});
