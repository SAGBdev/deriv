import { cleanLatexOutput } from './latex';
import type {
	OnnxDtype,
	OnnxRunnerMode,
	OnnxWorkerRequest,
	OnnxWorkerResponse
} from './onnx.worker';
import type { OcrInput, OcrProgress, OcrProvider, OcrRecognizeOptions, OcrResult } from './types';

export interface OnnxModelPreset {
	id: string;
	modelId: string;
	name: string;
	tagline: string;
	label: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	subfolder?: string;
	sizeHint: string;
}

export const ONNX_MODEL_PRESETS: readonly OnnxModelPreset[] = [
	{
		id: 'pix2text-mfr-1.5',
		modelId: 'strangelab/pix2text-mfr-1.5-onnx-cache-fp16-storage',
		name: 'Pix2Text MFR 1.5',
		tagline: 'Handwritten',
		label: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
		runner: 'pipeline',
		dtype: 'fp32',
		subfolder: '',
		sizeHint: '~73 MB'
	},
	{
		id: 'formulanet',
		modelId: 'alephpi/FormulaNet',
		name: 'FormulaNet',
		tagline: 'Fast',
		label: 'FormulaNet (~80 MB · Fast)',
		runner: 'formulanet',
		dtype: 'fp32',
		sizeHint: '~80 MB'
	},
	{
		id: 'texify',
		modelId: 'Xenova/texify',
		name: 'Texify q8',
		tagline: 'Multi-line',
		label: 'Texify q8 (~240 MB · Multi-line)',
		runner: 'pipeline',
		dtype: 'q8',
		sizeHint: '~240 MB'
	},
	{
		id: 'nougat-latex',
		modelId: 'onnx-community/nougat-latex-base-ONNX',
		name: 'Nougat-LaTeX q8',
		tagline: 'Apache-2.0',
		label: 'Nougat-LaTeX q8 (~250 MB · Apache-2.0)',
		runner: 'pipeline',
		dtype: 'q8',
		sizeHint: '~250 MB'
	}
] as const;

export const DEFAULT_ONNX_MODEL_ID = ONNX_MODEL_PRESETS[0].modelId;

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
	subfolder?: string;
	label?: string;
	getPreset?: () => Pick<OnnxModelPreset, 'modelId' | 'runner' | 'dtype' | 'subfolder'>;
	workerFactory?: () => WorkerLike;
}

export interface OnnxRecognizeOptions extends OcrRecognizeOptions {
	preset?: Pick<OnnxModelPreset, 'modelId' | 'runner' | 'dtype' | 'subfolder'>;
}

export interface OnnxOcrProvider extends OcrProvider {
	recognize(
		input: OcrInput,
		signalOrOptions?: AbortSignal | OnnxRecognizeOptions
	): Promise<OcrResult>;
}

function normalizeOptions(signalOrOptions?: AbortSignal | OnnxRecognizeOptions): {
	signal?: AbortSignal;
	onProgress?: (progress: OcrProgress) => void;
	preset?: Pick<OnnxModelPreset, 'modelId' | 'runner' | 'dtype' | 'subfolder'>;
} {
	if (!signalOrOptions) return {};
	if (signalOrOptions instanceof AbortSignal) {
		return { signal: signalOrOptions };
	}
	return signalOrOptions;
}

export function createOnnxOcrProvider(options: OnnxOcrOptions = {}): OnnxOcrProvider {
	const fallbackPreset: Pick<OnnxModelPreset, 'modelId' | 'runner' | 'dtype' | 'subfolder'> = {
		modelId: options.modelId ?? DEFAULT_ONNX_MODEL_ID,
		runner: options.runner ?? ONNX_MODEL_PRESETS[0].runner,
		dtype: options.dtype ?? ONNX_MODEL_PRESETS[0].dtype,
		subfolder: options.subfolder ?? ONNX_MODEL_PRESETS[0].subfolder
	};
	const label = options.label ?? 'In-Browser ONNX';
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
			signalOrOptions?: AbortSignal | OnnxRecognizeOptions
		): Promise<OcrResult> {
			const { signal, onProgress, preset: presetOverride } = normalizeOptions(signalOrOptions);
			if (signal?.aborted) {
				return Promise.reject(new DOMException('OCR aborted', 'AbortError'));
			}

			const preset = presetOverride ?? (options.getPreset ? options.getPreset() : fallbackPreset);
			const activeWorker = getWorker();
			const requestId = nextRequestId++;
			const start = performance.now();

			return new Promise<OcrResult>((resolve, reject) => {
				const cleanup = () => {
					pendingRequests.delete(requestId);
					activeWorker.removeEventListener('message', onMessage);
					activeWorker.removeEventListener('error', onError);
					signal?.removeEventListener('abort', onAbort);
				};

				const onAbort = () => {
					cleanup();
					if (worker === activeWorker) {
						activeWorker.postMessage({ type: 'cancel', id: requestId });
					}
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

					const durationMs = Math.round(performance.now() - start);
					resolve({
						latex: cleanLatexOutput(msg.rawText),
						rawText: msg.rawText,
						providerId: 'onnx-worker',
						durationMs,
						note: `${preset.modelId} · ${msg.device.toUpperCase()} · ${durationMs}ms`
					});
				};

				pendingRequests.set(requestId, { cleanup, reject });
				activeWorker.addEventListener('message', onMessage);
				activeWorker.addEventListener('error', onError);
				signal?.addEventListener('abort', onAbort, { once: true });

				activeWorker.postMessage({
					type: 'recognize',
					id: requestId,
					modelId: preset.modelId,
					runner: preset.runner,
					dtype: preset.dtype,
					subfolder: preset.subfolder,
					blob: input.blob
				});
			});
		},
		dispose() {
			worker?.terminate();
			worker = null;
			for (const entry of [...pendingRequests.values()]) {
				entry.cleanup();
				entry.reject(new Error('ONNX worker disposed.'));
			}
		}
	};
}
