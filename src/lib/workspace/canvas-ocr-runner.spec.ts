import { describe, expect, it, vi } from 'vitest';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import { CanvasOcrRunner } from './canvas-ocr-runner.ts';
import type { CaptureGroup } from './types.ts';

function makeGroup(id: string): CaptureGroup {
	return {
		id,
		rect: { x: 0, y: 0, width: 100, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: '',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: true
	};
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
		providerId: 'mock',
		durationMs: 12,
		...(note ? { note } : {})
	};
}

describe('CanvasOcrRunner', () => {
	it('exports region, reports progress, updates group latex/note, and opens popover on success', async () => {
		const group = makeGroup('g1');
		const onCaptureSettled = vi.fn();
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

		const runner = new CanvasOcrRunner({
			exportRegion,
			recognizeWithModel,
			getModelLabel: () => 'Mock',
			getStrokes: () => [],
			getImages: () => [],
			getCaptureGroup: (id) => (id === 'g1' ? group : undefined),
			onCaptureSettled,
			onPersistCaptures: vi.fn()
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
		const onCaptureSettled = vi.fn();
		let receivedSignal: AbortSignal | undefined;
		let resolveRecognize!: (value: OcrResult) => void;

		const runner = new CanvasOcrRunner({
			exportRegion: () => Promise.resolve(FAKE_OCR_INPUT),
			recognizeWithModel: (_input, _override, options) => {
				receivedSignal = options?.signal;
				return new Promise<OcrResult>((resolve) => {
					resolveRecognize = resolve;
				});
			},
			getModelLabel: () => 'Mock',
			getStrokes: () => [],
			getImages: () => [],
			getCaptureGroup: () => group,
			onCaptureSettled,
			onPersistCaptures: vi.fn()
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
		const onCaptureSettled = vi.fn();

		const runner = new CanvasOcrRunner({
			exportRegion: () => Promise.resolve(FAKE_OCR_INPUT),
			recognizeWithModel: () => Promise.reject(new Error('Network offline')),
			getModelLabel: () => 'Mock',
			getStrokes: () => [],
			getImages: () => [],
			getCaptureGroup: () => group,
			onCaptureSettled,
			onPersistCaptures: vi.fn()
		});

		await runner.runCaptureGroup(group);

		expect(group.ocrError).toBe('Network offline');
		expect(group.isRecognizing).toBe(false);
		expect(onCaptureSettled).toHaveBeenCalledWith('g1');
	});

	it('updates modelOverride, persists captures, and reruns OCR on setCaptureModelOverride', async () => {
		const group = makeGroup('g1');
		const onPersistCaptures = vi.fn();
		const recognizeWithModel = vi.fn(() => Promise.resolve(makeOcrResult('\\alpha')));

		const runner = new CanvasOcrRunner({
			exportRegion: () => Promise.resolve(FAKE_OCR_INPUT),
			recognizeWithModel,
			getModelLabel: () => 'Custom Model',
			getStrokes: () => [],
			getImages: () => [],
			getCaptureGroup: () => group,
			onCaptureSettled: vi.fn(),
			onPersistCaptures
		});

		runner.setCaptureModelOverride(group, { providerId: 'mock' });
		await vi.waitFor(() => {
			expect(group.latex).toBe('\\alpha');
		});

		expect(onPersistCaptures).toHaveBeenCalledTimes(1);
		expect(group.modelOverride).toEqual({ providerId: 'mock' });
		expect(group.modelLabel).toBe('Custom Model');
	});

	it('ignores stale group object and writes OCR results to the live capture looked up by ID', async () => {
		const stale = makeGroup('g1');
		let live: CaptureGroup | undefined = stale;
		const onCaptureSettled = vi.fn();
		let resolveRecognize!: (value: OcrResult) => void;

		const runner = new CanvasOcrRunner({
			exportRegion: () => Promise.resolve(FAKE_OCR_INPUT),
			recognizeWithModel: () =>
				new Promise<OcrResult>((resolve) => {
					resolveRecognize = resolve;
				}),
			getModelLabel: () => 'Mock',
			getStrokes: () => [],
			getImages: () => [],
			getCaptureGroup: (id) => (id === 'g1' ? live : undefined),
			onCaptureSettled,
			onPersistCaptures: vi.fn()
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
