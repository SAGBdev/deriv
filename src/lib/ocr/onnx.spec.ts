import { describe, expect, it, vi } from 'vitest';
import { createOnnxOcrProvider, DEFAULT_ONNX_MODEL_ID, ONNX_MODEL_PRESETS } from './onnx';
import { FakeWorker } from './test-helpers';
import type { OcrProgress } from './types';

const dummyInput = {
	blob: new Blob(['png'], { type: 'image/png' }),
	base64: 'cG5n',
	dataUrl: 'data:image/png;base64,cG5n',
	width: 100,
	height: 40
};

describe('createOnnxOcrProvider', () => {
	it('streams progress and cleans returned LaTeX', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({ workerFactory: () => fakeWorker });
		const progressEvents: OcrProgress[] = [];

		const promise = provider.recognize(dummyInput, {
			onProgress: (p) => progressEvents.push(p)
		});

		expect(fakeWorker.posted).toHaveLength(1);
		const req = fakeWorker.posted[0];
		expect(req.type).toBe('recognize');
		if (req.type !== 'recognize') throw new Error('Expected recognize request');
		expect(req.modelId).toBe(DEFAULT_ONNX_MODEL_ID);
		expect(req.subfolder).toBe('');

		fakeWorker.emitMessage({
			type: 'progress',
			id: req.id,
			progress: { status: 'downloading', progress: 42, message: 'Downloading (42%)…' }
		});
		fakeWorker.emitMessage({
			type: 'result',
			id: req.id,
			rawText: '$$\\frac{1}{2}$$',
			device: 'wasm'
		});

		const result = await promise;
		expect(progressEvents).toHaveLength(1);
		expect(progressEvents[0].progress).toBe(42);
		expect(result.latex).toBe('\\frac{1}{2}');
		expect(result.providerId).toBe('onnx-worker');
		expect(result.note).toContain('WASM');

		provider.dispose?.();
		expect(fakeWorker.terminated).toBe(true);
	});

	it('propagates worker errors and supports AbortSignal', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({ workerFactory: () => fakeWorker });

		const aborted = new AbortController();
		aborted.abort();
		await expect(provider.recognize(dummyInput, aborted.signal)).rejects.toMatchObject({
			name: 'AbortError'
		});

		const onProgress = vi.fn();
		const errPromise = provider.recognize(dummyInput, { onProgress });
		const req = fakeWorker.posted[0];
		fakeWorker.emitMessage({ type: 'error', id: req.id, message: 'Model failed to load' });

		await expect(errPromise).rejects.toThrow('Model failed to load');
	});

	it('posts a cancel message to the worker when an in-flight request aborts without terminating the worker', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({ workerFactory: () => fakeWorker });
		const controller = new AbortController();

		const pending = provider.recognize(dummyInput, { signal: controller.signal });
		expect(fakeWorker.posted).toHaveLength(1);
		const req = fakeWorker.posted[0];
		expect(req.type).toBe('recognize');

		controller.abort();

		await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
		expect(fakeWorker.posted).toHaveLength(2);
		expect(fakeWorker.posted[1]).toEqual({ type: 'cancel', id: req.id });
		expect(fakeWorker.terminated).toBe(false);
	});

	it('terminates the worker and rejects still-pending promises on dispose', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({ workerFactory: () => fakeWorker });

		const pendingA = provider.recognize(dummyInput);
		const pendingB = provider.recognize(dummyInput);

		provider.dispose?.();

		expect(fakeWorker.terminated).toBe(true);
		await expect(pendingA).rejects.toMatchObject({ name: 'AbortError' });
		await expect(pendingB).rejects.toMatchObject({ name: 'AbortError' });
	});

	it('resolves preset overrides from OcrRecognizeOptions.selection', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({ workerFactory: () => fakeWorker });
		const secondPreset = ONNX_MODEL_PRESETS[1];

		const promise = provider.recognize(dummyInput, {
			selection: { providerId: 'onnx-worker', onnxPresetId: secondPreset.id }
		});

		const req = fakeWorker.posted[0];
		expect(req.type).toBe('recognize');
		if (req.type !== 'recognize') throw new Error('Expected recognize request');
		expect(req.modelId).toBe(secondPreset.modelId);
		expect(req.runner).toBe(secondPreset.runner);

		fakeWorker.emitMessage({ type: 'result', id: req.id, rawText: 'z^2', device: 'wasm' });
		const result = await promise;
		expect(result.latex).toBe('z^2');
		expect(result.note).toContain(secondPreset.modelId);
	});

	it('forwards fp16 dtype, preferredDevices, devicePreference, and grayscale flag for texteller3', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({
			workerFactory: () => fakeWorker,
			getDevicePreference: () => 'webgpu'
		});
		const texteller = ONNX_MODEL_PRESETS.find((p) => p.id === 'texteller3');
		expect(texteller?.dtype).toBe('fp16');
		expect(texteller?.preferredDevices).toEqual(['webgpu', 'wasm']);
		expect(texteller?.grayscale).toBe(true);

		const promise = provider.recognize(dummyInput, {
			selection: { providerId: 'onnx-worker', onnxPresetId: 'texteller3' }
		});
		const req = fakeWorker.posted[0];
		expect(req.type).toBe('recognize');
		if (req.type !== 'recognize') throw new Error('Expected recognize request');
		expect(req.modelId).toBe('onnx-community/TexTeller3-ONNX');
		expect(req.dtype).toBe('fp16');
		expect(req.preferredDevices).toEqual(['webgpu', 'wasm']);
		expect(req.devicePreference).toBe('webgpu');
		expect(req.grayscale).toBe(true);

		fakeWorker.emitMessage({ type: 'result', id: req.id, rawText: 'x', device: 'webgpu' });
		await expect(promise).resolves.toMatchObject({ latex: 'x' });
	});

	it('terminates and respawns the worker after a worker error event', async () => {
		const workers: FakeWorker[] = [];
		const provider = createOnnxOcrProvider({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});

		const firstPromise = provider.recognize(dummyInput);
		workers[0].emitError('WASM OOM');
		await expect(firstPromise).rejects.toThrow('WASM OOM');
		expect(workers[0].terminated).toBe(true);

		const secondPromise = provider.recognize(dummyInput);
		expect(workers).toHaveLength(2);
		const req = workers[1].posted[0];
		if (req.type !== 'recognize') throw new Error('Expected recognize request');
		workers[1].emitMessage({ type: 'result', id: req.id, rawText: 'x', device: 'wasm' });
		await expect(secondPromise).resolves.toMatchObject({ latex: 'x' });
	});

	it('terminates and resets the worker when aborting an active model download', async () => {
		const workers: FakeWorker[] = [];
		const provider = createOnnxOcrProvider({
			workerFactory: () => {
				const w = new FakeWorker();
				workers.push(w);
				return w;
			}
		});
		const controller = new AbortController();

		const firstPromise = provider.recognize(dummyInput, { signal: controller.signal });
		const req = workers[0].posted[0];
		if (req.type !== 'recognize') throw new Error('Expected recognize request');
		workers[0].emitMessage({
			type: 'progress',
			id: req.id,
			progress: { status: 'downloading', progress: 15, message: 'Downloading…' }
		});
		controller.abort();

		await expect(firstPromise).rejects.toMatchObject({ name: 'AbortError' });
		expect(workers[0].terminated).toBe(true);

		const secondPromise = provider.recognize(dummyInput);
		expect(workers).toHaveLength(2);
		const req2 = workers[1].posted[0];
		if (req2.type !== 'recognize') throw new Error('Expected recognize request');
		workers[1].emitMessage({ type: 'result', id: req2.id, rawText: 'y', device: 'wasm' });
		await expect(secondPromise).resolves.toMatchObject({ latex: 'y' });
	});

	it('ignores malformed worker messages without matching id and rejects malformed payloads matching requestId', async () => {
		const fakeWorker = new FakeWorker();
		const provider = createOnnxOcrProvider({ workerFactory: () => fakeWorker });

		const pending = provider.recognize(dummyInput);
		const req = fakeWorker.posted[0];

		// Malformed payload without valid id is safely ignored
		fakeWorker.emitMessage({ type: 'result', rawText: 'bad' } as never);
		fakeWorker.emitMessage(null as never);

		// Malformed payload with matching id (invalid device) rejects cleanly instead of crashing
		fakeWorker.emitMessage({
			type: 'result',
			id: req.id,
			rawText: 'x^2',
			device: 'invalid-device'
		} as never);

		await expect(pending).rejects.toThrow('ONNX worker returned a malformed message.');
	});
});
