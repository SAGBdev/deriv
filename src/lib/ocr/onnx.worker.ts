import {
	cat,
	env,
	InterruptableStoppingCriteria,
	pipeline,
	PreTrainedTokenizer,
	RawImage,
	Tensor,
	VisionEncoderDecoderModel,
	type ImageToTextPipeline
} from '@huggingface/transformers';
import {
	FORMULANET_SIZE,
	preprocessBlobForFormulaNet,
	preprocessBlobForTexTeller
} from './preprocess';
import type { OcrProgress } from './types';

export type OnnxRunnerMode = 'formulanet' | 'pipeline';
export type OnnxDtype = 'fp32' | 'fp16' | 'q8' | 'q4';

export interface OnnxRecognizeRequest {
	type: 'recognize';
	id: number;
	modelId: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	subfolder?: string;
	grayscale?: boolean;
	blob: Blob;
}

export interface OnnxCancelRequest {
	type: 'cancel';
	id: number;
}

export type OnnxWorkerRequest = OnnxRecognizeRequest | OnnxCancelRequest;

export type OnnxWorkerResponse =
	| {
			type: 'progress';
			id: number;
			progress: OcrProgress;
	  }
	| {
			type: 'result';
			id: number;
			rawText: string;
			device: 'webgpu' | 'wasm';
	  }
	| {
			type: 'error';
			id: number;
			message: string;
	  };

const baseUrl = import.meta.env.BASE_URL.endsWith('/')
	? import.meta.env.BASE_URL
	: `${import.meta.env.BASE_URL}/`;
env.allowLocalModels = import.meta.env.DEV;
env.localModelPath = `${baseUrl}models/`;

type LoadedRunner =
	| {
			kind: 'formulanet';
			model: VisionEncoderDecoderModel;
			tokenizer: PreTrainedTokenizer;
			device: 'wasm';
	  }
	| {
			kind: 'pipeline';
			pipe: ImageToTextPipeline;
			device: 'wasm';
	  };

export interface OnnxWorkerController {
	handleMessage(data: OnnxWorkerRequest | null | undefined): void;
}

async function disposeRunner(runnerPromise: Promise<LoadedRunner>): Promise<void> {
	let loaded: LoadedRunner;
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

interface ForwardableModel {
	forward?: (...args: unknown[]) => Promise<unknown>;
}

type UnrefableMessagePort = MessagePort & { unref?: () => void };

let yieldChannel: MessageChannel | null = null;
const pendingYieldResolvers: (() => void)[] = [];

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

function attachStepYield(model: ForwardableModel | undefined): void {
	if (!model || typeof model.forward !== 'function') return;
	const originalForward = model.forward.bind(model);
	model.forward = async (...args: unknown[]): Promise<unknown> => {
		const output = await originalForward(...args);
		await yieldToMacrotask();
		return output;
	};
}

export function createOnnxWorkerController(
	postMessage: (msg: OnnxWorkerResponse) => void
): OnnxWorkerController {
	let cachedKey: string | null = null;
	let cachedRunnerPromise: Promise<LoadedRunner> | null = null;

	const queue: OnnxRecognizeRequest[] = [];
	const cancelledIds = new Set<number>();
	let activeRequestId: number | null = null;
	let activeStoppingCriteria: InterruptableStoppingCriteria | null = null;
	let isProcessing = false;

	function postIfNotCancelled(msg: OnnxWorkerResponse): void {
		if (cancelledIds.has(msg.id)) return;
		postMessage(msg);
	}

	const PROGRESS_THROTTLE_MS = 100;

	function createProgressCallback(requestId: number) {
		const lastProgressByFile = new Map<string, number>();
		const lastEmitTimeByFile = new Map<string, number>();

		return (info: { status?: string; file?: string; progress?: number }) => {
			if (info.status === 'progress' && typeof info.progress === 'number') {
				const fileKey = info.file ?? '';
				const roundedProgress = Math.round(info.progress);
				const prevProgress = lastProgressByFile.get(fileKey);
				if (prevProgress === roundedProgress) return;

				const now = performance.now();
				const prevTime = lastEmitTimeByFile.get(fileKey);
				const isFirst = prevProgress === undefined;
				const isComplete = roundedProgress >= 100;
				if (
					!isFirst &&
					!isComplete &&
					prevTime !== undefined &&
					now - prevTime < PROGRESS_THROTTLE_MS
				) {
					return;
				}

				lastProgressByFile.set(fileKey, roundedProgress);
				lastEmitTimeByFile.set(fileKey, now);
				postIfNotCancelled({
					type: 'progress',
					id: requestId,
					progress: {
						status: 'downloading',
						file: info.file,
						progress: roundedProgress,
						message: `Loading ${info.file ?? 'model'} (${roundedProgress}%)…`
					}
				});
			} else if (info.status === 'ready') {
				postIfNotCancelled({
					type: 'progress',
					id: requestId,
					progress: {
						status: 'ready',
						message: 'Model ready.'
					}
				});
			}
		};
	}

	async function loadRunner(
		modelId: string,
		runner: OnnxRunnerMode,
		dtype: OnnxDtype,
		subfolder: string | undefined,
		requestId: number
	): Promise<LoadedRunner | null> {
		const key = `${runner}:${modelId}:${dtype}:${subfolder ?? 'onnx'}`;
		if (cachedRunnerPromise && cachedKey === key) {
			return cachedRunnerPromise;
		}

		const previousRunnerPromise = cachedRunnerPromise;
		cachedKey = null;
		cachedRunnerPromise = null;

		if (previousRunnerPromise) {
			await disposeRunner(previousRunnerPromise);
		}

		if (cancelledIds.has(requestId)) {
			return null;
		}

		const nextRunnerPromise = (async (): Promise<LoadedRunner> => {
			postIfNotCancelled({
				type: 'progress',
				id: requestId,
				progress: {
					status: 'loading',
					message: `Loading ${modelId} (WASM)…`
				}
			});

			const progress_callback = createProgressCallback(requestId);

			try {
				const subfolderOpt = subfolder !== undefined ? { subfolder } : {};

				if (runner === 'formulanet') {
					const [model, tokenizer] = await Promise.all([
						VisionEncoderDecoderModel.from_pretrained(modelId, {
							dtype,
							...subfolderOpt,
							progress_callback
						}),
						PreTrainedTokenizer.from_pretrained(modelId)
					]);
					attachStepYield(model);
					return { kind: 'formulanet' as const, model, tokenizer, device: 'wasm' as const };
				}

				const pipe = await pipeline('image-to-text', modelId, {
					device: 'wasm',
					dtype,
					...subfolderOpt,
					progress_callback
				});
				attachStepYield(pipe.model);
				return { kind: 'pipeline' as const, pipe, device: 'wasm' as const };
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

	async function handleRecognize(data: OnnxRecognizeRequest): Promise<void> {
		if (cancelledIds.has(data.id)) return;

		try {
			const loaded = await loadRunner(
				data.modelId,
				data.runner,
				data.dtype,
				data.subfolder,
				data.id
			);
			if (!loaded || cancelledIds.has(data.id)) return;

			postIfNotCancelled({
				type: 'progress',
				id: data.id,
				progress: {
					status: 'recognizing',
					message: `Recognizing formula (${loaded.device.toUpperCase()})…`
				}
			});

			const stoppingCriteria = new InterruptableStoppingCriteria();
			activeStoppingCriteria = stoppingCriteria;

			let rawText = '';

			if (loaded.kind === 'formulanet') {
				const normalized = await preprocessBlobForFormulaNet(data.blob);
				if (cancelledIds.has(data.id)) return;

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
				if (cancelledIds.has(data.id)) return;

				const decoded = loaded.tokenizer.batch_decode(outputs as Tensor, {
					skip_special_tokens: true
				});
				rawText = decoded[0] ?? '';
			} else {
				let image: RawImage;
				if (
					data.grayscale &&
					typeof createImageBitmap === 'function' &&
					typeof OffscreenCanvas !== 'undefined'
				) {
					const gray = await preprocessBlobForTexTeller(data.blob);
					if (cancelledIds.has(data.id)) return;
					image = new RawImage(new Uint8ClampedArray(gray.data), gray.width, gray.height, 1);
				} else {
					image = await RawImage.fromBlob(data.blob);
					if (cancelledIds.has(data.id)) return;
					if (data.grayscale) {
						image.grayscale();
					}
				}

				const output = await loaded.pipe(image, {
					max_new_tokens: 256,
					stopping_criteria: [stoppingCriteria]
				});
				if (cancelledIds.has(data.id)) return;

				const first = Array.isArray(output) ? output[0] : output;
				rawText =
					first && typeof first === 'object' && 'generated_text' in first
						? String(first.generated_text ?? '')
						: '';
			}

			postIfNotCancelled({
				type: 'result',
				id: data.id,
				rawText,
				device: loaded.device
			});
		} catch (err) {
			postIfNotCancelled({
				type: 'error',
				id: data.id,
				message: err instanceof Error ? err.message : 'ONNX inference failed.'
			});
		}
	}

	async function drainQueue(): Promise<void> {
		if (isProcessing) return;
		isProcessing = true;

		try {
			while (queue.length > 0) {
				const next = queue.shift();
				if (!next) continue;

				activeRequestId = next.id;
				try {
					await handleRecognize(next);
				} finally {
					cancelledIds.delete(next.id);
					activeRequestId = null;
					activeStoppingCriteria = null;
				}
			}
		} finally {
			isProcessing = false;
			if (queue.length > 0) {
				void drainQueue();
			}
		}
	}

	return {
		handleMessage(data: OnnxWorkerRequest | null | undefined): void {
			if (!data) return;

			if (data.type === 'cancel') {
				const queuedIndex = queue.findIndex((item) => item.id === data.id);
				if (queuedIndex >= 0) {
					queue.splice(queuedIndex, 1);
					return;
				}
				if (activeRequestId === data.id) {
					cancelledIds.add(data.id);
					activeStoppingCriteria?.interrupt();
				}
				return;
			}

			if (data.type === 'recognize') {
				queue.push(data);
				void drainQueue();
			}
		}
	};
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
	const controller = createOnnxWorkerController((msg) => self.postMessage(msg));
	self.addEventListener('message', (event: MessageEvent<OnnxWorkerRequest>) => {
		controller.handleMessage(event.data);
	});
}
