import {
	DEFAULT_ONNX_MODEL_ID,
	OCR_PROVIDER_LABELS,
	ONNX_MODEL_PRESETS,
	type OnnxModelPreset
} from './metadata';
import { runOcrProvider } from './provider-runner';
import {
	extractOnnxMessageId,
	parseOnnxWorkerResponse,
	type OnnxDevice,
	type OnnxDevicePreference,
	type OnnxDtype,
	type OnnxRunnerMode,
	type OnnxWorkerRequest,
	type OnnxWorkerResponse
} from './onnx-protocol';
import type { OcrInput, OcrProgress, OcrProvider, OcrRecognizeOptions, OcrResult } from './types';

export { DEFAULT_ONNX_MODEL_ID, ONNX_MODEL_PRESETS, type OnnxModelPreset } from './metadata';
export type { OnnxDevice, OnnxDevicePreference } from './onnx-protocol';

export interface WorkerLike {
	postMessage(message: OnnxWorkerRequest): void;
	addEventListener(
		type: 'message',
		listener: (event: MessageEvent<OnnxWorkerResponse>) => void
	): void;
	addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	removeEventListener(
		type: 'message',
		listener: (event: MessageEvent<OnnxWorkerResponse>) => void
	): void;
	removeEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
	terminate(): void;
}

export interface OnnxOcrOptions {
	modelId?: string;
	runner?: OnnxRunnerMode;
	dtype?: OnnxDtype;
	preferredDevices?: readonly OnnxDevice[];
	devicePreference?: OnnxDevicePreference;
	subfolder?: string;
	grayscale?: boolean;
	label?: string;
	getPreset?: () => Pick<
		OnnxModelPreset,
		'modelId' | 'runner' | 'dtype' | 'preferredDevices' | 'subfolder' | 'grayscale'
	>;
	getDevicePreference?: () => OnnxDevicePreference;
	workerFactory?: () => WorkerLike;
}

export function createOnnxOcrProvider(options: OnnxOcrOptions = {}): OcrProvider {
	const fallbackPreset: Pick<
		OnnxModelPreset,
		'modelId' | 'runner' | 'dtype' | 'preferredDevices' | 'subfolder' | 'grayscale'
	> = {
		modelId: options.modelId ?? DEFAULT_ONNX_MODEL_ID,
		runner: options.runner ?? ONNX_MODEL_PRESETS[0].runner,
		dtype: options.dtype ?? ONNX_MODEL_PRESETS[0].dtype,
		preferredDevices: options.preferredDevices ?? ONNX_MODEL_PRESETS[0].preferredDevices,
		subfolder: options.subfolder ?? ONNX_MODEL_PRESETS[0].subfolder,
		grayscale: options.grayscale ?? ONNX_MODEL_PRESETS[0].grayscale
	};
	const label = options.label ?? OCR_PROVIDER_LABELS['onnx-worker'];
	const createWorker =
		options.workerFactory ??
		(() => new Worker(new URL('./onnx.worker.ts', import.meta.url), { type: 'module' }));

	let worker: WorkerLike | null = null;
	let nextRequestId = 1;
	const pendingRequests = new Map<
		number,
		{ cleanup: () => void; reject: (reason?: unknown) => void }
	>();

	function getWorker(): WorkerLike {
		if (!worker) {
			worker = createWorker();
		}
		return worker;
	}

	return {
		id: 'onnx-worker',
		label,
		recognize(
			input: OcrInput,
			signalOrOptions?: AbortSignal | OcrRecognizeOptions
		): Promise<OcrResult> {
			return runOcrProvider('onnx-worker', signalOrOptions, ({ signal, onProgress, selection }) => {
				const selectionPreset =
					selection?.providerId === 'onnx-worker'
						? ONNX_MODEL_PRESETS.find((p) => p.id === selection.onnxPresetId)
						: undefined;
				const preset =
					selectionPreset ?? (options.getPreset ? options.getPreset() : fallbackPreset);
				const activeWorker = getWorker();
				const requestId = nextRequestId++;

				return new Promise((resolve, reject) => {
					let lastProgressStatus: OcrProgress['status'] | null = null;
					const cleanup = () => {
						pendingRequests.delete(requestId);
						activeWorker.removeEventListener('message', onMessage);
						activeWorker.removeEventListener('error', onError);
						signal?.removeEventListener('abort', onAbort);
					};

					const resetWorker = () => {
						if (worker === activeWorker) {
							activeWorker.terminate();
							worker = null;
						}
					};

					const onAbort = () => {
						cleanup();
						if (worker === activeWorker) {
							if (lastProgressStatus === 'downloading' && pendingRequests.size === 0) {
								resetWorker();
							} else {
								activeWorker.postMessage({ type: 'cancel', id: requestId });
							}
						}
						reject(new DOMException('OCR aborted', 'AbortError'));
					};

					const onError = (event: ErrorEvent) => {
						cleanup();
						resetWorker();
						reject(new Error(event.message || 'ONNX worker crashed.'));
					};

					const onMessage = (event: MessageEvent<OnnxWorkerResponse>) => {
						const payload: unknown = event.data;
						const msg = parseOnnxWorkerResponse(payload);
						if (!msg) {
							const id = extractOnnxMessageId(payload);
							if (id === requestId) {
								cleanup();
								reject(new Error('ONNX worker returned a malformed message.'));
							}
							return;
						}
						if (msg.id !== requestId) return;

						if (msg.type === 'progress') {
							lastProgressStatus = msg.progress.status;
							onProgress?.(msg.progress);
							return;
						}

						cleanup();

						if (msg.type === 'error') {
							reject(new Error(msg.message));
							return;
						}

						resolve({
							rawText: msg.rawText,
							note: (durationMs) =>
								`${preset.modelId} · ${msg.device.toUpperCase()} · ${durationMs}ms`
						});
					};

					pendingRequests.set(requestId, { cleanup, reject });
					activeWorker.addEventListener('message', onMessage);
					activeWorker.addEventListener('error', onError);
					signal?.addEventListener('abort', onAbort, { once: true });

					const devicePreference: OnnxDevicePreference = options.getDevicePreference
						? options.getDevicePreference()
						: (options.devicePreference ?? 'auto');

					activeWorker.postMessage({
						type: 'recognize',
						id: requestId,
						modelId: preset.modelId,
						runner: preset.runner,
						dtype: preset.dtype,
						preferredDevices: preset.preferredDevices,
						devicePreference,
						subfolder: preset.subfolder,
						grayscale: preset.grayscale,
						blob: input.blob
					});
				});
			});
		},
		dispose() {
			worker?.terminate();
			worker = null;
			for (const entry of [...pendingRequests.values()]) {
				entry.cleanup();
				entry.reject(new DOMException('ONNX worker disposed.', 'AbortError'));
			}
		}
	};
}
