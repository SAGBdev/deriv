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

import { InterruptableStoppingCriteria, Tensor } from '@huggingface/transformers';
import { probeWebGpuCapabilities, resolveCandidateDevices } from './onnx-device';
import { attachStepYield, yieldToMacrotask } from './onnx-runners';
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

	it('passes an InterruptableStoppingCriteria instance in stopping_criteria for both formulanet and pipeline runners', async () => {
		const pipeStoppingCriteria: unknown[] = [];
		const pipeFn = vi.fn((_image: { tag: string }, options?: { stopping_criteria?: unknown[] }) => {
			pipeStoppingCriteria.push(options?.stopping_criteria);
			return Promise.resolve([{ generated_text: 'pipe-ok' }]);
		});
		mocks.pipeline.mockResolvedValue(
			Object.assign(pipeFn, { dispose: vi.fn().mockResolvedValue(undefined) })
		);

		const modelStoppingCriteria: unknown[] = [];
		const model = {
			generate: vi.fn((options?: { stopping_criteria?: unknown[] }) => {
				modelStoppingCriteria.push(options?.stopping_criteria);
				return Promise.resolve(new Tensor('int64', [], [1, 1]));
			}),
			dispose: vi.fn().mockResolvedValue([])
		};
		mocks.modelFromPretrained.mockResolvedValue(model);
		mocks.tokenizerFromPretrained.mockResolvedValue({
			batch_decode: vi.fn(() => ['formulanet-ok'])
		});

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(makeRecognizeRequest(1, { runner: 'pipeline' }));
		controller.handleMessage(
			makeRecognizeRequest(2, {
				modelId: 'alephpi/FormulaNet',
				runner: 'formulanet',
				dtype: 'fp32'
			})
		);

		await vi.waitFor(() => {
			expect(messages.filter((m) => m.type === 'result')).toHaveLength(2);
		});

		expect(pipeStoppingCriteria).toHaveLength(1);
		expect(Array.isArray(pipeStoppingCriteria[0])).toBe(true);
		expect((pipeStoppingCriteria[0] as unknown[])[0]).toBeInstanceOf(InterruptableStoppingCriteria);

		expect(modelStoppingCriteria).toHaveLength(1);
		expect(Array.isArray(modelStoppingCriteria[0])).toBe(true);
		expect((modelStoppingCriteria[0] as unknown[])[0]).toBeInstanceOf(
			InterruptableStoppingCriteria
		);
	});

	it('interrupts active multi-step decoding after step 1, yields macrotasks between forward steps, suppresses cancelled output, and runs the next queued request', async () => {
		const stepCountsByTag: Record<string, number> = {};
		const seenCriteria: InterruptableStoppingCriteria[] = [];

		const model = {
			forward: vi.fn(() => Promise.resolve({ logits: [] })),
			generate: vi.fn(
				async (options?: {
					max_new_tokens?: number;
					stopping_criteria?: InterruptableStoppingCriteria[];
				}) => {
					const criteria = options?.stopping_criteria?.[0];
					if (criteria) {
						seenCriteria.push(criteria);
					}
					const tag = seenCriteria.length === 1 ? 'req-1' : 'req-2';
					stepCountsByTag[tag] = 0;

					const maxSteps = tag === 'req-1' ? (options?.max_new_tokens ?? 256) : 3;
					for (let step = 0; step < maxSteps; step++) {
						// Simulate a synchronous/microtask WASM forward step where cancellation
						// arrives as a macrotask message on the worker event loop.
						if (tag === 'req-1' && step === 0) {
							const cancelChannel = new MessageChannel();
							cancelChannel.port1.onmessage = () => {
								cancelChannel.port1.close();
								cancelChannel.port2.close();
								controller.handleMessage({ type: 'cancel', id: 1 });
							};
							cancelChannel.port2.postMessage(undefined);
						}
						await model.forward();
						stepCountsByTag[tag]++;
						if (criteria?.interrupted) {
							break;
						}
					}
					return new Tensor('int64', [], [1, 1]);
				}
			),
			dispose: vi.fn().mockResolvedValue([])
		};

		mocks.modelFromPretrained.mockResolvedValue(model);
		mocks.tokenizerFromPretrained.mockResolvedValue({
			batch_decode: vi.fn(() => ['x^2'])
		});

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(
			makeRecognizeRequest(1, {
				modelId: 'alephpi/FormulaNet',
				runner: 'formulanet',
				dtype: 'fp32'
			})
		);
		controller.handleMessage(
			makeRecognizeRequest(2, {
				modelId: 'alephpi/FormulaNet',
				runner: 'formulanet',
				dtype: 'fp32'
			})
		);

		await vi.waitFor(() => {
			expect(messages.some((m) => m.type === 'result' && m.id === 2)).toBe(true);
		});

		expect(seenCriteria).toHaveLength(2);
		expect(seenCriteria[0].interrupted).toBe(true);
		expect(seenCriteria[1].interrupted).toBe(false);
		expect(stepCountsByTag['req-1']).toBe(1);
		expect(stepCountsByTag['req-2']).toBe(3);

		const resultIds = messages.filter((m) => m.type === 'result').map((m) => m.id);
		const errorIds = messages.filter((m) => m.type === 'error').map((m) => m.id);
		expect(resultIds).toEqual([2]);
		expect(errorIds).toEqual([]);
	});

	it('deduplicates integer percentages, throttles intermediate progress bursts, preserves initial/100%/ready, and tracks files independently', async () => {
		let fakeNow = 0;
		const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);

		let capturedCallback!: (info: { status?: string; file?: string; progress?: number }) => void;
		const pipeFn = Object.assign(
			vi.fn(() => Promise.resolve([{ generated_text: 'ok' }])),
			{ dispose: vi.fn().mockResolvedValue(undefined) }
		);
		mocks.pipeline.mockImplementationOnce(
			(
				_task: string,
				_model: string,
				options?: {
					progress_callback?: (info: { status?: string; file?: string; progress?: number }) => void;
				}
			) => {
				if (options?.progress_callback) {
					capturedCallback = options.progress_callback;
				}
				return Promise.resolve(pipeFn);
			}
		);

		try {
			const messages: OnnxWorkerResponse[] = [];
			const controller = createOnnxWorkerController((msg) => messages.push(msg));
			controller.handleMessage(makeRecognizeRequest(1));

			await vi.waitFor(() => {
				expect(capturedCallback).toBeDefined();
			});

			// 1. Slow stream with 1,200 chunks across 0..100% -> at most 101 downloading messages
			const beforeSlow = messages.filter(
				(m) => m.type === 'progress' && m.progress.status === 'downloading'
			).length;
			for (let i = 0; i < 1200; i++) {
				fakeNow += 20; // >100ms per integer percentage step
				capturedCallback({
					status: 'progress',
					file: 'model.onnx',
					progress: (i / 1199) * 100
				});
			}
			const slowMsgs = messages
				.slice(beforeSlow)
				.filter((m) => m.type === 'progress' && m.progress.status === 'downloading');
			expect(slowMsgs.length).toBeLessThanOrEqual(101);
			expect(slowMsgs[0]).toMatchObject({ progress: { file: 'model.onnx', progress: 0 } });
			expect(slowMsgs[slowMsgs.length - 1]).toMatchObject({
				progress: { file: 'model.onnx', progress: 100 }
			});

			// 2. Fast burst on a second file -> throttled to 100ms intervals, always emitting first & 100%
			const burstStart = messages.length;
			fakeNow = 50000;
			for (let pct = 0; pct <= 100; pct++) {
				capturedCallback({ status: 'progress', file: 'tokenizer.json', progress: pct });
				fakeNow += 10;
			}
			const burstMsgs = messages
				.slice(burstStart)
				.filter((m) => m.type === 'progress' && m.progress.status === 'downloading');
			expect(burstMsgs[0]).toMatchObject({ progress: { file: 'tokenizer.json', progress: 0 } });
			expect(burstMsgs[burstMsgs.length - 1]).toMatchObject({
				progress: { file: 'tokenizer.json', progress: 100 }
			});
			// 1000ms total span at 100ms interval -> initial + ~10 throttled + 100%
			expect(burstMsgs.length).toBeLessThanOrEqual(12);

			// 3. ready event is never throttled
			capturedCallback({ status: 'ready' });
			expect(messages.some((m) => m.type === 'progress' && m.progress.status === 'ready')).toBe(
				true
			);
		} finally {
			nowSpy.mockRestore();
		}
	});

	it('converts images to grayscale before pipeline inference only when grayscale is true', async () => {
		const grayscaleCalls: string[] = [];
		mocks.rawImageFromBlob.mockImplementation(async (blob: Blob) => {
			const tag = await blob.text();
			return {
				tag,
				grayscale: vi.fn(() => {
					grayscaleCalls.push(tag);
				})
			};
		});
		mocks.pipeline.mockResolvedValue(
			Object.assign(
				vi.fn((image: { tag: string }) => Promise.resolve([{ generated_text: image.tag }])),
				{ dispose: vi.fn().mockResolvedValue(undefined) }
			)
		);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(makeRecognizeRequest(1));
		controller.handleMessage(makeRecognizeRequest(2, { grayscale: true }));

		await vi.waitFor(() => {
			expect(messages.filter((m) => m.type === 'result')).toHaveLength(2);
		});

		expect(grayscaleCalls).toEqual(['img-2']);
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
});

describe('yieldToMacrotask', () => {
	it('resolves asynchronously via MessageChannel without calling setTimeout', async () => {
		const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
		try {
			let resolved = false;
			const promise = yieldToMacrotask().then(() => {
				resolved = true;
			});

			// Microtasks alone must not resolve a macrotask yield
			await Promise.resolve();
			expect(resolved).toBe(false);

			await promise;
			expect(resolved).toBe(true);
			expect(setTimeoutSpy).not.toHaveBeenCalled();
		} finally {
			setTimeoutSpy.mockRestore();
		}
	});

	it('preserves FIFO ordering under concurrent yields', async () => {
		const order: number[] = [];
		await Promise.all([
			yieldToMacrotask().then(() => order.push(1)),
			yieldToMacrotask().then(() => order.push(2)),
			yieldToMacrotask().then(() => order.push(3))
		]);
		expect(order).toEqual([1, 2, 3]);
	});

	it('falls back to setTimeout when MessageChannel is undefined', async () => {
		vi.stubGlobal('MessageChannel', undefined);
		const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
		try {
			await yieldToMacrotask();
			expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
			expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 0);
		} finally {
			setTimeoutSpy.mockRestore();
			vi.unstubAllGlobals();
		}
	});
});

describe('createOnnxWorkerController root subfolder loading', () => {
	it('bypasses pipeline() for subfolder "" to avoid hardcoded onnx/ 404 metadata probes', async () => {
		const fakeModel = { forward: vi.fn(), dispose: vi.fn().mockResolvedValue(undefined) };
		const fakeTokenizer = { kind: 'tokenizer' };
		const fakeProcessor = { kind: 'processor' };
		const fakePipe = Object.assign(vi.fn().mockResolvedValue([{ generated_text: 'x^2 + 1' }]), {
			model: fakeModel,
			dispose: vi.fn().mockResolvedValue(undefined)
		});

		mocks.modelFromPretrained.mockResolvedValueOnce(fakeModel);
		mocks.autoTokenizerFromPretrained.mockResolvedValueOnce(fakeTokenizer);
		mocks.autoProcessorFromPretrained.mockResolvedValueOnce(fakeProcessor);
		mocks.imageToTextPipelineCtor.mockReturnValueOnce(fakePipe);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg), {
			probeWebGpu: () => Promise.resolve({ available: false, hasFp16: false })
		});

		controller.handleMessage(
			makeRecognizeRequest(1, {
				modelId: 'strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage',
				runner: 'pipeline',
				dtype: 'fp32',
				subfolder: ''
			})
		);

		await vi.waitFor(() => {
			expect(messages.some((m) => m.type === 'result')).toBe(true);
		});

		expect(mocks.pipeline).not.toHaveBeenCalled();
		expect(mocks.modelFromPretrained).toHaveBeenCalledWith(
			'strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage',
			{ device: 'wasm', dtype: 'fp32', subfolder: '' }
		);
		expect(mocks.autoTokenizerFromPretrained).toHaveBeenCalledTimes(1);
		expect(mocks.autoProcessorFromPretrained).toHaveBeenCalledTimes(1);
		expect(mocks.imageToTextPipelineCtor).toHaveBeenCalledWith({
			task: 'image-to-text',
			model: fakeModel,
			tokenizer: fakeTokenizer,
			processor: fakeProcessor
		});
		expect(messages.find((m) => m.type === 'result')).toEqual({
			type: 'result',
			id: 1,
			rawText: 'x^2 + 1',
			device: 'wasm'
		});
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

	it('reports a descriptive error when FormulaNet generate() returns a non-Tensor output', async () => {
		const model = {
			generate: vi.fn(() => Promise.resolve({ notATensor: true })),
			dispose: vi.fn().mockResolvedValue([])
		};
		mocks.modelFromPretrained.mockResolvedValueOnce(model);
		mocks.tokenizerFromPretrained.mockResolvedValueOnce({
			batch_decode: vi.fn(() => ['should-not-run'])
		});

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		controller.handleMessage(
			makeRecognizeRequest(1, {
				modelId: 'alephpi/FormulaNet',
				runner: 'formulanet',
				dtype: 'fp32'
			})
		);

		await vi.waitFor(() => {
			expect(messages.some((m) => m.type === 'error')).toBe(true);
		});

		expect(messages.find((m) => m.type === 'error')).toEqual({
			type: 'error',
			id: 1,
			message: 'FormulaNet returned an unexpected non-Tensor output.'
		});
	});

	it('wraps model.forward idempotently in attachStepYield', async () => {
		const originalForward = vi.fn((...args: unknown[]) => Promise.resolve(args[0]));
		const model = { forward: originalForward };

		expect(attachStepYield(model)).toBe(true);
		const firstWrapped = model.forward;
		expect(attachStepYield(model)).toBe(false);
		expect(model.forward).toBe(firstWrapped);

		await expect(model.forward('arg')).resolves.toBe('arg');
		expect(originalForward).toHaveBeenCalledWith('arg');
	});
});
