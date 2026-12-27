import { env, InterruptableStoppingCriteria } from '@huggingface/transformers';
import { formatDeviceLabel, type WebGpuCapabilities } from './onnx-device';
import {
	extractOnnxMessageId,
	parseOnnxWorkerRequest,
	type OnnxRecognizeRequest,
	type OnnxWorkerResponse
} from './onnx-protocol';
import { createOnnxRunnerCache, runOnnxInference } from './onnx-runners';

const baseUrl = import.meta.env.BASE_URL.endsWith('/')
	? import.meta.env.BASE_URL
	: `${import.meta.env.BASE_URL}/`;
env.allowLocalModels = import.meta.env.DEV;
env.localModelPath = `${baseUrl}models/`;

export interface OnnxWorkerControllerOptions {
	probeWebGpu?: () => Promise<WebGpuCapabilities>;
}

export interface OnnxWorkerController {
	handleMessage(data: unknown): void;
}

export function createOnnxWorkerController(
	postMessage: (msg: OnnxWorkerResponse) => void,
	options: OnnxWorkerControllerOptions = {}
): OnnxWorkerController {
	const queue: OnnxRecognizeRequest[] = [];
	const cancelledIds = new Set<number>();
	let activeRequestId: number | null = null;
	let activeStoppingCriteria: InterruptableStoppingCriteria | null = null;
	let isProcessing = false;

	const isCancelled = (requestId: number): boolean => cancelledIds.has(requestId);

	function postIfNotCancelled(msg: OnnxWorkerResponse): void {
		if (cancelledIds.has(msg.id)) return;
		postMessage(msg);
	}

	const runnerCache = createOnnxRunnerCache({
		probeWebGpu: options.probeWebGpu,
		emit: postIfNotCancelled,
		isCancelled
	});

	async function handleRecognize(data: OnnxRecognizeRequest): Promise<void> {
		if (cancelledIds.has(data.id)) return;

		try {
			const loaded = await runnerCache.load({
				modelId: data.modelId,
				runner: data.runner,
				dtype: data.dtype,
				preferredDevices: data.preferredDevices,
				devicePreference: data.devicePreference,
				subfolder: data.subfolder,
				requestId: data.id
			});
			if (!loaded || cancelledIds.has(data.id)) return;

			postIfNotCancelled({
				type: 'progress',
				id: data.id,
				progress: {
					status: 'recognizing',
					message: `Recognizing formula (${formatDeviceLabel(loaded.device)})…`
				}
			});

			const stoppingCriteria = new InterruptableStoppingCriteria();
			activeStoppingCriteria = stoppingCriteria;

			const rawText = await runOnnxInference(loaded, data, stoppingCriteria, isCancelled);
			if (rawText === null || cancelledIds.has(data.id)) return;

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
		handleMessage(data: unknown): void {
			const parsed = parseOnnxWorkerRequest(data);
			if (!parsed) {
				const id = extractOnnxMessageId(data);
				if (id !== null) {
					postIfNotCancelled({
						type: 'error',
						id,
						message: 'Malformed ONNX worker request.'
					});
				}
				return;
			}

			if (parsed.type === 'cancel') {
				const queuedIndex = queue.findIndex((item) => item.id === parsed.id);
				if (queuedIndex >= 0) {
					queue.splice(queuedIndex, 1);
					return;
				}
				if (activeRequestId === parsed.id) {
					cancelledIds.add(parsed.id);
					activeStoppingCriteria?.interrupt();
				}
				return;
			}

			queue.push(parsed);
			void drainQueue();
		}
	};
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
	const controller = createOnnxWorkerController((msg) => self.postMessage(msg));
	self.addEventListener('message', (event: MessageEvent<unknown>) => {
		controller.handleMessage(event.data);
	});
}
