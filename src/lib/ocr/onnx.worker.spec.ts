import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnnxRecognizeRequest, OnnxWorkerResponse } from './onnx.worker';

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
	rawImageFromBlob: vi.fn(),
	preprocessBlobForFormulaNet: vi.fn(),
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

	return {
		env: { allowLocalModels: false, localModelPath: '' },
		InterruptableStoppingCriteria: MockInterruptableStoppingCriteria,
		pipeline: mocks.pipeline,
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
	preprocessBlobForFormulaNet: mocks.preprocessBlobForFormulaNet
}));

import { InterruptableStoppingCriteria } from '@huggingface/transformers';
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
			generate: vi.fn(() => Promise.resolve({})),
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

	it('burst benchmark: executes zero wasted queued inferences for 5 queued requests with 3 cancellations', async () => {
		const inferenceDelayMs = 15;
		const executedIds: string[] = [];

		const pipeFn = vi.fn(async (image: { tag: string }) => {
			executedIds.push(image.tag);
			await new Promise((resolve) => setTimeout(resolve, inferenceDelayMs));
			return [{ generated_text: `res:${image.tag}` }];
		});
		const pipeWithDispose = Object.assign(pipeFn, {
			dispose: vi.fn().mockResolvedValue(undefined)
		});
		mocks.pipeline.mockResolvedValue(pipeWithDispose);

		const messages: OnnxWorkerResponse[] = [];
		const controller = createOnnxWorkerController((msg) => messages.push(msg));

		const start = performance.now();
		for (let id = 1; id <= 5; id++) {
			controller.handleMessage(makeRecognizeRequest(id));
		}

		// Cancel 3 queued jobs (2, 3, 4) before they ever start
		controller.handleMessage({ type: 'cancel', id: 2 });
		controller.handleMessage({ type: 'cancel', id: 3 });
		controller.handleMessage({ type: 'cancel', id: 4 });

		await vi.waitFor(() => {
			expect(messages.some((m) => m.type === 'result' && m.id === 5)).toBe(true);
		});
		const elapsedMs = performance.now() - start;

		// Only #1 and #5 executed; 0 wasted queued inferences
		expect(executedIds).toEqual(['img-1', 'img-5']);
		expect(pipeFn).toHaveBeenCalledTimes(2);
		expect(elapsedMs).toBeLessThan(inferenceDelayMs * 5);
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
				return Promise.resolve({});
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
							setTimeout(() => {
								controller.handleMessage({ type: 'cancel', id: 1 });
							}, 0);
						}
						await model.forward();
						stepCountsByTag[tag]++;
						if (criteria?.interrupted) {
							break;
						}
					}
					return {};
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

	it('before-and-after benchmark: cancelling a 256-step decoding job after step 1 unblocks the queued job in 1 step instead of 256', async () => {
		const totalSteps = 256;
		const stepDelayMs = 1;

		async function runScenario(respectStoppingCriteria: boolean): Promise<{
			cancelledSteps: number;
			elapsedMs: number;
			queuedCompleted: boolean;
		}> {
			let cancelledSteps = 0;

			const pipeFn = vi.fn(
				async (
					image: { tag: string },
					options?: {
						max_new_tokens?: number;
						stopping_criteria?: InterruptableStoppingCriteria[];
					}
				) => {
					const criteria = options?.stopping_criteria?.[0];
					if (image.tag === 'img-1') {
						const maxSteps = options?.max_new_tokens ?? totalSteps;
						for (let step = 0; step < maxSteps; step++) {
							await new Promise((resolve) => setTimeout(resolve, stepDelayMs));
							cancelledSteps++;
							if (step === 0) {
								controller.handleMessage({ type: 'cancel', id: 1 });
							}
							if (respectStoppingCriteria && criteria?.interrupted) {
								break;
							}
						}
					}
					return [{ generated_text: `done:${image.tag}` }];
				}
			);
			mocks.pipeline.mockResolvedValue(
				Object.assign(pipeFn, { dispose: vi.fn().mockResolvedValue(undefined) })
			);

			const messages: OnnxWorkerResponse[] = [];
			const controller = createOnnxWorkerController((msg) => messages.push(msg));

			const start = performance.now();
			controller.handleMessage(makeRecognizeRequest(1));
			controller.handleMessage(makeRecognizeRequest(2));

			await vi.waitFor(
				() => {
					expect(messages.some((m) => m.type === 'result' && m.id === 2)).toBe(true);
				},
				{ timeout: 5000 }
			);
			const elapsedMs = performance.now() - start;

			return {
				cancelledSteps,
				elapsedMs,
				queuedCompleted: messages.some((m) => m.type === 'result' && m.id === 2)
			};
		}

		const baseline = await runScenario(false);
		const postFix = await runScenario(true);

		expect(baseline.queuedCompleted).toBe(true);
		expect(baseline.cancelledSteps).toBe(256);

		expect(postFix.queuedCompleted).toBe(true);
		expect(postFix.cancelledSteps).toBeLessThanOrEqual(1);
		expect(postFix.elapsedMs).toBeLessThan(baseline.elapsedMs);
	});
});
