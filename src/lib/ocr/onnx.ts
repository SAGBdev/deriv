import { cleanLatexOutput } from './latex';
import type { OnnxWorkerRequest, OnnxWorkerResponse } from './onnx.worker';
import type { OcrInput, OcrProgress, OcrProvider, OcrRecognizeOptions, OcrResult } from './types';

export const DEFAULT_ONNX_MODEL_ID = 'alephpi/FormulaNet';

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
	label?: string;
	workerFactory?: () => WorkerLike;
}

function normalizeOptions(signalOrOptions?: AbortSignal | OcrRecognizeOptions): {
	signal?: AbortSignal;
	onProgress?: (progress: OcrProgress) => void;
} {
	if (!signalOrOptions) return {};
	if (signalOrOptions instanceof AbortSignal) {
		return { signal: signalOrOptions };
	}
	return signalOrOptions;
}

export function createOnnxOcrProvider(options: OnnxOcrOptions = {}): OcrProvider {
	const modelId = options.modelId ?? DEFAULT_ONNX_MODEL_ID;
	const label = options.label ?? 'FormulaNet (In-Browser)';
	const createWorker =
		options.workerFactory ??
		(() => new Worker(new URL('./onnx.worker.ts', import.meta.url), { type: 'module' }));

	let worker: WorkerLike | null = null;
	let nextRequestId = 1;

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
			const { signal, onProgress } = normalizeOptions(signalOrOptions);
			if (signal?.aborted) {
				return Promise.reject(new DOMException('OCR aborted', 'AbortError'));
			}

			const activeWorker = getWorker();
			const requestId = nextRequestId++;
			const start = performance.now();

			return new Promise<OcrResult>((resolve, reject) => {
				const cleanup = () => {
					activeWorker.removeEventListener('message', onMessage);
					activeWorker.removeEventListener('error', onError);
					signal?.removeEventListener('abort', onAbort);
				};

				const onAbort = () => {
					cleanup();
					reject(new DOMException('OCR aborted', 'AbortError'));
				};

				const onError = (event: ErrorEvent) => {
					cleanup();
					reject(new Error(event.message || 'ONNX worker crashed.'));
				};

				const onMessage = (event: MessageEvent<OnnxWorkerResponse>) => {
					const msg = event.data;
					if (!msg || msg.id !== requestId) return;

					if (msg.type === 'progress') {
						onProgress?.(msg.progress);
						return;
					}

					cleanup();

					if (msg.type === 'error') {
						reject(new Error(msg.message));
						return;
					}

					resolve({
						latex: cleanLatexOutput(msg.rawText),
						rawText: msg.rawText,
						providerId: 'onnx-worker',
						durationMs: Math.round(performance.now() - start),
						note: `${modelId} · ${msg.device.toUpperCase()} · ${Math.round(performance.now() - start)}ms`
					});
				};

				activeWorker.addEventListener('message', onMessage);
				activeWorker.addEventListener('error', onError);
				signal?.addEventListener('abort', onAbort, { once: true });

				activeWorker.postMessage({
					type: 'recognize',
					id: requestId,
					modelId,
					blob: input.blob
				});
			});
		},
		dispose() {
			worker?.terminate();
			worker = null;
		}
	};
}
