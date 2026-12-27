import {
	AutoProcessor,
	AutoTokenizer,
	cat,
	ImageToTextPipeline,
	type InterruptableStoppingCriteria,
	pipeline,
	PreTrainedTokenizer,
	RawImage,
	Tensor,
	VisionEncoderDecoderModel
} from '@huggingface/transformers';
import {
	formatDeviceLabel,
	probeWebGpuCapabilities,
	resolveCandidateDevices,
	type WebGpuCapabilities
} from './onnx-device';
import { createProgressCallback } from './onnx-progress';
import type {
	OnnxDevice,
	OnnxDevicePreference,
	OnnxDtype,
	OnnxRecognizeRequest,
	OnnxRunnerMode,
	OnnxWorkerResponse
} from './onnx-protocol';
import {
	FORMULANET_SIZE,
	preprocessBlobForFormulaNet,
	preprocessBlobForTexTeller
} from './preprocess';

export type LoadedOnnxRunner =
	| {
			kind: 'formulanet';
			model: VisionEncoderDecoderModel;
			tokenizer: PreTrainedTokenizer;
			device: OnnxDevice;
	  }
	| {
			kind: 'pipeline';
			pipe: ImageToTextPipeline;
			device: OnnxDevice;
	  };

export interface ForwardableModel {
	forward?: (...args: unknown[]) => Promise<unknown>;
}

type UnrefableMessagePort = MessagePort & { unref?: () => void };

let yieldChannel: MessageChannel | null = null;
const pendingYieldResolvers: (() => void)[] = [];
const stepYieldWrappedModels = new WeakSet<object>();

function getYieldChannel(): MessageChannel {
	if (!yieldChannel) {
		yieldChannel = new MessageChannel();
		yieldChannel.port1.onmessage = () => {
			const next = pendingYieldResolvers.shift();
			next?.();
		};
		(yieldChannel.port1 as UnrefableMessagePort).unref?.();
		(yieldChannel.port2 as UnrefableMessagePort).unref?.();
	}
	return yieldChannel;
}

export function yieldToMacrotask(): Promise<void> {
	if (typeof MessageChannel === 'undefined') {
		return new Promise((resolve) => {
			setTimeout(resolve, 0);
		});
	}
	const channel = getYieldChannel();
	return new Promise((resolve) => {
		pendingYieldResolvers.push(resolve);
		channel.port2.postMessage(undefined);
	});
}

export function attachStepYield(model: ForwardableModel | undefined): boolean {
	if (!model || typeof model.forward !== 'function') return false;
	if (stepYieldWrappedModels.has(model)) return false;

	const originalForward = model.forward.bind(model);
	model.forward = async (...args: unknown[]): Promise<unknown> => {
		const output = await originalForward(...args);
		await yieldToMacrotask();
		return output;
	};
	stepYieldWrappedModels.add(model);
	return true;
}

export async function disposeRunner(runnerPromise: Promise<LoadedOnnxRunner>): Promise<void> {
	let loaded: LoadedOnnxRunner;
	try {
		loaded = await runnerPromise;
	} catch {
		return;
	}

	try {
		if (loaded.kind === 'formulanet') {
			await loaded.model.dispose();
		} else {
			await loaded.pipe.dispose();
		}
	} catch {
		// Best-effort disposal so switching presets still succeeds.
	}
}

export interface OnnxRunnerCacheOptions {
	probeWebGpu?: () => Promise<WebGpuCapabilities>;
	emit: (msg: OnnxWorkerResponse) => void;
	isCancelled: (requestId: number) => boolean;
}

export interface LoadOnnxRunnerParams {
	modelId: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	preferredDevices: readonly OnnxDevice[] | undefined;
	devicePreference: OnnxDevicePreference | undefined;
	subfolder: string | undefined;
	requestId: number;
}

export function createOnnxRunnerCache(options: OnnxRunnerCacheOptions) {
	let cachedKey: string | null = null;
	let cachedRunnerPromise: Promise<LoadedOnnxRunner> | null = null;
	let webgpuProbePromise: Promise<WebGpuCapabilities> | null = null;

	function getWebGpuCapabilities(): Promise<WebGpuCapabilities> {
		if (!webgpuProbePromise) {
			webgpuProbePromise = (options.probeWebGpu ?? probeWebGpuCapabilities)();
		}
		return webgpuProbePromise;
	}

	async function load(params: LoadOnnxRunnerParams): Promise<LoadedOnnxRunner | null> {
		const effectivePreference: OnnxDevicePreference = params.devicePreference ?? 'auto';
		const key = `${params.runner}:${params.modelId}:${params.dtype}:${params.subfolder ?? 'onnx'}:${effectivePreference}`;
		if (cachedRunnerPromise && cachedKey === key) {
			return cachedRunnerPromise;
		}

		const previousRunnerPromise = cachedRunnerPromise;
		cachedKey = null;
		cachedRunnerPromise = null;

		if (previousRunnerPromise) {
			await disposeRunner(previousRunnerPromise);
		}

		if (options.isCancelled(params.requestId)) {
			return null;
		}

		const nextRunnerPromise = (async (): Promise<LoadedOnnxRunner> => {
			const webgpu =
				effectivePreference === 'wasm'
					? { available: false, hasFp16: false }
					: await getWebGpuCapabilities();
			const candidates = resolveCandidateDevices({
				preferredDevices: params.preferredDevices,
				devicePreference: effectivePreference,
				dtype: params.dtype,
				webgpu
			});

			const progress_callback = createProgressCallback(params.requestId, options.emit);
			const subfolderOpt = params.subfolder !== undefined ? { subfolder: params.subfolder } : {};
			let lastError: unknown;

			try {
				for (let i = 0; i < candidates.length; i++) {
					const device = candidates[i];
					const hasFallback = i < candidates.length - 1;

					options.emit({
						type: 'progress',
						id: params.requestId,
						progress: {
							status: 'loading',
							message: `Loading ${params.modelId} (${formatDeviceLabel(device)})…`
						}
					});

					try {
						if (params.runner === 'formulanet') {
							const [model, tokenizer] = await Promise.all([
								VisionEncoderDecoderModel.from_pretrained(params.modelId, {
									device,
									dtype: params.dtype,
									...subfolderOpt,
									progress_callback
								}),
								PreTrainedTokenizer.from_pretrained(params.modelId)
							]);
							attachStepYield(model);
							return { kind: 'formulanet' as const, model, tokenizer, device };
						}

						// Bypass pipeline() and omit progress_callback on model.from_pretrained when loading from a
						// non-'onnx' subfolder (e.g. root '') because transformers.js get_pipeline_files() and
						// get_model_files() both hardcode 'onnx/' and emit doomed 404 HEAD probes.
						if (params.subfolder !== undefined && params.subfolder !== 'onnx') {
							const [model, tokenizer, processor] = await Promise.all([
								VisionEncoderDecoderModel.from_pretrained(params.modelId, {
									device,
									dtype: params.dtype,
									...subfolderOpt
								}),
								AutoTokenizer.from_pretrained(params.modelId, {
									...subfolderOpt,
									progress_callback
								}),
								AutoProcessor.from_pretrained(params.modelId, {
									...subfolderOpt,
									progress_callback
								})
							]);
							progress_callback({ status: 'ready' });
							const pipe = new ImageToTextPipeline({
								task: 'image-to-text',
								model,
								tokenizer,
								processor
							});
							attachStepYield(pipe.model);
							return { kind: 'pipeline' as const, pipe, device };
						}

						const pipe = await pipeline('image-to-text', params.modelId, {
							device,
							dtype: params.dtype,
							...subfolderOpt,
							progress_callback
						});
						attachStepYield(pipe.model);
						return { kind: 'pipeline' as const, pipe, device };
					} catch (err) {
						lastError = err;
						if (options.isCancelled(params.requestId) || !hasFallback) {
							throw err;
						}
					}
				}

				throw lastError instanceof Error
					? lastError
					: new Error('No ONNX execution device available.');
			} catch (err) {
				if (cachedKey === key) {
					cachedRunnerPromise = null;
					cachedKey = null;
				}
				throw err;
			}
		})();

		cachedKey = key;
		cachedRunnerPromise = nextRunnerPromise;
		return nextRunnerPromise;
	}

	return { load };
}

export async function runOnnxInference(
	loaded: LoadedOnnxRunner,
	request: OnnxRecognizeRequest,
	stoppingCriteria: InterruptableStoppingCriteria,
	isCancelled: (requestId: number) => boolean
): Promise<string | null> {
	if (loaded.kind === 'formulanet') {
		const normalized = await preprocessBlobForFormulaNet(request.blob);
		if (isCancelled(request.id)) return null;

		const singleChannel = new Tensor('float32', normalized, [
			1,
			1,
			FORMULANET_SIZE,
			FORMULANET_SIZE
		]);
		const pixelValues = cat([singleChannel, singleChannel, singleChannel], 1);

		const outputs = await loaded.model.generate({
			inputs: pixelValues,
			max_new_tokens: 256,
			stopping_criteria: [stoppingCriteria]
		});
		if (isCancelled(request.id)) return null;

		if (!(outputs instanceof Tensor)) {
			throw new Error('FormulaNet returned an unexpected non-Tensor output.');
		}

		const decoded = loaded.tokenizer.batch_decode(outputs, {
			skip_special_tokens: true
		});
		return decoded[0] ?? '';
	}

	let image: RawImage;
	if (
		request.grayscale &&
		typeof createImageBitmap === 'function' &&
		typeof OffscreenCanvas !== 'undefined'
	) {
		const gray = await preprocessBlobForTexTeller(request.blob);
		if (isCancelled(request.id)) return null;
		image = new RawImage(new Uint8ClampedArray(gray.data), gray.width, gray.height, 1);
	} else {
		image = await RawImage.fromBlob(request.blob);
		if (isCancelled(request.id)) return null;
		if (request.grayscale) {
			image.grayscale();
		}
	}

	const output = await loaded.pipe(image, {
		max_new_tokens: 256,
		stopping_criteria: [stoppingCriteria]
	});
	if (isCancelled(request.id)) return null;

	const first = Array.isArray(output) ? output[0] : output;
	return first && typeof first === 'object' && 'generated_text' in first
		? String(first.generated_text ?? '')
		: '';
}
