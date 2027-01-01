import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnnxRecognizeRequest, OnnxWorkerResponse } from './onnx-protocol';

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

const mocks = vi.hoisted(() => ({
	pipeline: vi.fn(),
	modelFromPretrained: vi.fn(),
	tokenizerFromPretrained: vi.fn(),
	autoTokenizerFromPretrained: vi.fn(),
	autoProcessorFromPretrained: vi.fn(),
	imageToTextPipelineCtor: vi.fn(),
	rawImageFromBlob: vi.fn(),
	preprocessBlobForFormulaNet: vi.fn(),
	preprocessBlobForTexTeller: vi.fn(),
	cat: vi.fn((tensors: unknown[]) => ({ tensors }))
}));

vi.mock('@huggingface/transformers', () => {
	class MockTensor {
		constructor(
			public dtype: string,
			public data: unknown,
			public dims: number[]
		) {}
	}

	class MockInterruptableStoppingCriteria {
		interrupted = false;

		interrupt(): void {
			this.interrupted = true;
		}

		reset(): void {
			this.interrupted = false;
		}

		_call(inputIds: number[][]): boolean[] {
			return new Array<boolean>(inputIds.length).fill(this.interrupted);
		}
	}

	class MockImageToTextPipeline {
		model: unknown;
		dispose = vi.fn().mockResolvedValue(undefined);
		constructor(args: { model: unknown }) {
			this.model = args.model;
			return mocks.imageToTextPipelineCtor(args) as MockImageToTextPipeline;
		}
	}

	return {
		env: { allowLocalModels: false, localModelPath: '' },
		InterruptableStoppingCriteria: MockInterruptableStoppingCriteria,
		pipeline: mocks.pipeline,
		ImageToTextPipeline: MockImageToTextPipeline,
		AutoTokenizer: {
			from_pretrained: mocks.autoTokenizerFromPretrained
		},
		AutoProcessor: {
			from_pretrained: mocks.autoProcessorFromPretrained
		},
		VisionEncoderDecoderModel: {
			from_pretrained: mocks.modelFromPretrained
		},
		PreTrainedTokenizer: {
			from_pretrained: mocks.tokenizerFromPretrained
		},
		RawImage: {
			fromBlob: mocks.rawImageFromBlob
		},
		Tensor: MockTensor,
		cat: mocks.cat
	};
});

vi.mock('./preprocess', () => ({
	FORMULANET_SIZE: 448,
	preprocessBlobForFormulaNet: mocks.preprocessBlobForFormulaNet,
	preprocessBlobForTexTeller: mocks.preprocessBlobForTexTeller
}));

import { Tensor } from '@huggingface/transformers';
import { probeWebGpuCapabilities, resolveCandidateDevices } from './onnx-device';
import { createOnnxWorkerController } from './onnx.worker';

function makeRecognizeRequest(
	id: number,
	overrides: Partial<OnnxRecognizeRequest> = {}
): OnnxRecognizeRequest {
	return {
		type: 'recognize',
		id,
		modelId: 'Xenova/texify',
		runner: 'pipeline',
		dtype: 'q8',
		blob: new Blob([`img-${id}`], { type: 'image/png' }),
		...overrides
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.rawImageFromBlob.mockImplementation(async (blob: Blob) => ({
		tag: await blob.text()
	}));
	mocks.preprocessBlobForFormulaNet.mockResolvedValue(new Float32Array(4));
});

describe('createOnnxWorkerController', () => {
	it('executes 3 concurrent recognize requests strictly serially with peak concurrency of 1', async () => {
		let inFlight = 0;
		let peakConcurrency = 0;
		const startedTags: string[] = [];
		const gates = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];
		let callIdx = 0;

		const pipeFn = vi.fn(async (image: { tag: string }) => {
			inFlight++;
			peakConcurrency = Math.max(peakConcurrency, inFlight);
			startedTags.push(image.tag);
			const gate = gates[callIdx++];
			await gate.promise;
			inFlight--;
			return [{ generated_text: `latex:${image.tag}` }];
		});
		const pipeWithDispose = Object.assign(pipeFn, {
			dispose: vi.fn().mockResolvedValue(undefined)
		});
		mocks.pipeline.mockResolvedValue(pipeWithDispose);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(makeRecognizeRequest(1));
		controller.handleMessage(makeRecognizeRequest(2));
		controller.handleMessage(makeRecognizeRequest(3));

		await vi.waitFor(() => {
			expect(startedTags).toEqual(['img-1']);
		});
		expect(peakConcurrency).toBe(1);

		gates[0].resolve();
		await vi.waitFor(() => {
			expect(startedTags).toEqual(['img-1', 'img-2']);
		});
		expect(peakConcurrency).toBe(1);

		gates[1].resolve();
		await vi.waitFor(() => {
			expect(startedTags).toEqual(['img-1', 'img-2', 'img-3']);
		});
		expect(peakConcurrency).toBe(1);

		gates[2].resolve();
		await vi.waitFor(() => {
			expect(messages.filter((m) => m.type === 'result')).toHaveLength(3);
		});

		const results = messages.filter((m) => m.type === 'result');
		expect(results.map((r) => ({ id: r.id, rawText: r.rawText }))).toEqual([
			{ id: 1, rawText: 'latex:img-1' },
			{ id: 2, rawText: 'latex:img-2' },
			{ id: 3, rawText: 'latex:img-3' }
		]);
		expect(peakConcurrency).toBe(1);
	});

	it('skips preprocessing and inference for cancelled queued requests and suppresses active cancelled responses', async () => {
		const activeGate = createDeferred<void>();
		const executedTags: string[] = [];

		const pipeFn = vi.fn(async (image: { tag: string }) => {
			executedTags.push(image.tag);
			if (image.tag === 'img-1') {
				await activeGate.promise;
			}
			return [{ generated_text: `ok:${image.tag}` }];
		});
		const pipeWithDispose = Object.assign(pipeFn, {
			dispose: vi.fn().mockResolvedValue(undefined)
		});
		mocks.pipeline.mockResolvedValue(pipeWithDispose);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(makeRecognizeRequest(1));
		controller.handleMessage(makeRecognizeRequest(2));
		controller.handleMessage(makeRecognizeRequest(3));

		await vi.waitFor(() => {
			expect(executedTags).toEqual(['img-1']);
		});

		// Cancel queued request #2 and active request #1
		controller.handleMessage({ type: 'cancel', id: 2 });
		controller.handleMessage({ type: 'cancel', id: 1 });

		activeGate.resolve();
		await vi.waitFor(() => {
			expect(messages.some((m) => m.type === 'result' && m.id === 3)).toBe(true);
		});

		// Queued request #2 never ran preprocessing or inference
		expect(mocks.rawImageFromBlob).toHaveBeenCalledTimes(2);
		expect(executedTags).toEqual(['img-1', 'img-3']);

		// Cancelled active request #1 emits no result or error; #3 succeeds
		const resultIds = messages.filter((m) => m.type === 'result').map((m) => m.id);
		const errorIds = messages.filter((m) => m.type === 'error').map((m) => m.id);
		expect(resultIds).toEqual([3]);
		expect(errorIds).toEqual([]);
	});

	it('disposes prior pipeline and formulanet model sessions before loading a new preset', async () => {
		const events: string[] = [];

		const firstPipeDispose = vi.fn(() => {
			events.push('dispose:pipeline-1');
			return Promise.resolve();
		});
		const firstPipe = Object.assign(
			vi.fn(() => Promise.resolve([{ generated_text: 'p1' }])),
			{ dispose: firstPipeDispose }
		);

		const secondModelDispose = vi.fn(() => {
			events.push('dispose:formulanet-2');
			return Promise.resolve([]);
		});
		const secondModel = {
			generate: vi.fn(() => Promise.resolve(new Tensor('int64', [], [1, 1]))),
			dispose: secondModelDispose
		};
		const secondTokenizer = {
			batch_decode: vi.fn(() => ['f2'])
		};

		const thirdPipeDispose = vi.fn(() => {
			events.push('dispose:pipeline-3');
			return Promise.resolve();
		});
		const thirdPipe = Object.assign(
			vi.fn(() => Promise.resolve([{ generated_text: 'p3' }])),
			{ dispose: thirdPipeDispose }
		);

		mocks.pipeline
			.mockImplementationOnce(() => {
				events.push('load:pipeline-1');
				return Promise.resolve(firstPipe);
			})
			.mockImplementationOnce(() => {
				events.push('load:pipeline-3');
				return Promise.resolve(thirdPipe);
			});

		mocks.modelFromPretrained.mockImplementationOnce(() => {
			events.push('load:formulanet-2');
			return Promise.resolve(secondModel);
		});
		mocks.tokenizerFromPretrained.mockResolvedValue(secondTokenizer);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(
			makeRecognizeRequest(1, { modelId: 'model-a', runner: 'pipeline', dtype: 'fp32' })
		);
		controller.handleMessage(
			makeRecognizeRequest(2, {
				modelId: 'alephpi/FormulaNet',
				runner: 'formulanet',
				dtype: 'fp32'
			})
		);
		controller.handleMessage(
			makeRecognizeRequest(3, { modelId: 'Xenova/texify', runner: 'pipeline', dtype: 'q8' })
		);

		await vi.waitFor(() => {
			expect(messages.filter((m) => m.type === 'result')).toHaveLength(3);
		});

		expect(firstPipeDispose).toHaveBeenCalledTimes(1);
		expect(secondModelDispose).toHaveBeenCalledTimes(1);
		expect(thirdPipeDispose).not.toHaveBeenCalled();

		// Disposal must occur strictly before loading the replacement preset
		expect(events).toEqual([
			'load:pipeline-1',
			'dispose:pipeline-1',
			'load:formulanet-2',
			'dispose:formulanet-2',
			'load:pipeline-3'
		]);

		const results = messages.filter((m) => m.type === 'result');
		expect(results.map((r) => r.rawText)).toEqual(['p1', 'f2', 'p3']);
	});

	it('uses WebGPU when preferred and available, falls back to WASM on init failure, and reloads when devicePreference changes', async () => {
		const webgpuPipeDispose = vi.fn().mockResolvedValue(undefined);
		const webgpuPipe = Object.assign(
			vi.fn(() => Promise.resolve([{ generated_text: 'gpu-ok' }])),
			{ dispose: webgpuPipeDispose }
		);
		const wasmPipe = Object.assign(
			vi.fn(() => Promise.resolve([{ generated_text: 'wasm-ok' }])),
			{ dispose: vi.fn().mockResolvedValue(undefined) }
		);

		mocks.pipeline
			.mockResolvedValueOnce(webgpuPipe)
			.mockRejectedValueOnce(new Error('WebGPU adapter lost'))
			.mockResolvedValueOnce(wasmPipe);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg), {
			probeWebGpu: () => Promise.resolve({ available: true, hasFp16: true })
		});

		// 1. Auto + fp16 + shader-f16 -> runs on WebGPU
		controller.handleMessage(
			makeRecognizeRequest(1, {
				modelId: 'onnx-community/TexTeller3-ONNX',
				dtype: 'fp16',
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'auto'
			})
		);

		// 2. Switching devicePreference to 'webgpu' invalidates cache, WebGPU init fails -> falls back to WASM
		controller.handleMessage(
			makeRecognizeRequest(2, {
				modelId: 'onnx-community/TexTeller3-ONNX',
				dtype: 'fp16',
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'webgpu'
			})
		);

		await vi.waitFor(() => {
			expect(messages.filter((m) => m.type === 'result')).toHaveLength(2);
		});

		const results = messages.filter((m) => m.type === 'result');
		expect(results[0]).toMatchObject({ id: 1, rawText: 'gpu-ok', device: 'webgpu' });
		expect(results[1]).toMatchObject({ id: 2, rawText: 'wasm-ok', device: 'wasm' });
		expect(webgpuPipeDispose).toHaveBeenCalledTimes(1);
		expect(mocks.pipeline).toHaveBeenNthCalledWith(
			1,
			'image-to-text',
			'onnx-community/TexTeller3-ONNX',
			expect.objectContaining({ device: 'webgpu', dtype: 'fp16' })
		);
		expect(mocks.pipeline).toHaveBeenNthCalledWith(
			3,
			'image-to-text',
			'onnx-community/TexTeller3-ONNX',
			expect.objectContaining({ device: 'wasm', dtype: 'fp16' })
		);
	});
});

describe('WebGPU capability probing and device resolution', () => {
	it('probes navigator.gpu safely across missing, null, rejected, and shader-f16 adapters', async () => {
		await expect(probeWebGpuCapabilities(undefined)).resolves.toEqual({
			available: false,
			hasFp16: false
		});
		await expect(
			probeWebGpuCapabilities({ gpu: { requestAdapter: () => Promise.resolve(null) } })
		).resolves.toEqual({ available: false, hasFp16: false });
		await expect(
			probeWebGpuCapabilities({
				gpu: { requestAdapter: () => Promise.reject(new Error('denied')) }
			})
		).resolves.toEqual({ available: false, hasFp16: false });
		await expect(
			probeWebGpuCapabilities({
				gpu: {
					requestAdapter: () =>
						Promise.resolve({ features: { has: (name: string) => name === 'shader-f16' } })
				}
			})
		).resolves.toEqual({ available: true, hasFp16: true });
		await expect(
			probeWebGpuCapabilities({
				gpu: {
					requestAdapter: () => Promise.resolve({ features: { has: () => false } })
				}
			})
		).resolves.toEqual({ available: true, hasFp16: false });
	});

	it('resolves ordered candidate devices from preset metadata, user preference, dtype, and capabilities', () => {
		const fullGpu = { available: true, hasFp16: true };
		const fp32OnlyGpu = { available: true, hasFp16: false };
		const noGpu = { available: false, hasFp16: false };

		// Auto respects preset preferredDevices and shader-f16 requirement for fp16
		expect(
			resolveCandidateDevices({
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'auto',
				dtype: 'fp16',
				webgpu: fullGpu
			})
		).toEqual(['webgpu', 'wasm']);
		expect(
			resolveCandidateDevices({
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'auto',
				dtype: 'fp16',
				webgpu: fp32OnlyGpu
			})
		).toEqual(['wasm']);
		expect(
			resolveCandidateDevices({
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'auto',
				dtype: 'fp32',
				webgpu: fp32OnlyGpu
			})
		).toEqual(['webgpu', 'wasm']);
		expect(
			resolveCandidateDevices({
				preferredDevices: ['wasm'],
				devicePreference: 'auto',
				dtype: 'q8',
				webgpu: fullGpu
			})
		).toEqual(['wasm']);

		// Explicit user overrides
		expect(
			resolveCandidateDevices({
				preferredDevices: ['wasm'],
				devicePreference: 'webgpu',
				dtype: 'q8',
				webgpu: fullGpu
			})
		).toEqual(['webgpu', 'wasm']);
		expect(
			resolveCandidateDevices({
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'webgpu',
				dtype: 'fp32',
				webgpu: noGpu
			})
		).toEqual(['wasm']);
		expect(
			resolveCandidateDevices({
				preferredDevices: ['webgpu', 'wasm'],
				devicePreference: 'wasm',
				dtype: 'fp16',
				webgpu: fullGpu
			})
		).toEqual(['wasm']);
	});
	it('drops malformed requests without numeric id and emits an error for malformed requests carrying a valid id', () => {
		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(null);
		controller.handleMessage({ type: 'recognize' });
		controller.handleMessage({ type: 'recognize', id: 1.5 });
		expect(messages).toEqual([]);

		controller.handleMessage({ type: 'recognize', id: 7, modelId: '' });
		expect(messages).toEqual([
			{
				type: 'error',
				id: 7,
				message: 'Malformed ONNX worker request.'
			}
		]);
	});
});
