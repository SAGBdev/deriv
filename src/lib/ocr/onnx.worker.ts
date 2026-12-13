import { env, pipeline, RawImage, type ImageToTextPipeline } from '@huggingface/transformers';
import type { OcrProgress } from './types';

export interface OnnxWorkerRequest {
	type: 'recognize';
	id: number;
	modelId: string;
	blob: Blob;
}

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

env.allowLocalModels = false;

let cachedModelId: string | null = null;
let cachedDevice: 'webgpu' | 'wasm' = 'wasm';
let cachedPipelinePromise: Promise<ImageToTextPipeline> | null = null;

async function hasWebGpu(): Promise<boolean> {
	if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false;
	try {
		const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
		const adapter = await gpu?.requestAdapter();
		return Boolean(adapter);
	} catch {
		return false;
	}
}

function getPipeline(modelId: string, requestId: number): Promise<ImageToTextPipeline> {
	if (cachedPipelinePromise && cachedModelId === modelId) {
		return cachedPipelinePromise;
	}

	cachedModelId = modelId;
	cachedPipelinePromise = (async () => {
		const useWebGpu = await hasWebGpu();
		cachedDevice = useWebGpu ? 'webgpu' : 'wasm';

		const postProgress = (progress: OcrProgress) => {
			const msg: OnnxWorkerResponse = { type: 'progress', id: requestId, progress };
			self.postMessage(msg);
		};

		postProgress({
			status: 'loading',
			message: `Loading ${modelId} (${cachedDevice.toUpperCase()})…`
		});

		const createPipe = (device: 'webgpu' | 'wasm') =>
			pipeline('image-to-text', modelId, {
				device,
				progress_callback: (info: { status?: string; file?: string; progress?: number }) => {
					if (info.status === 'progress' && typeof info.progress === 'number') {
						postProgress({
							status: 'downloading',
							file: info.file,
							progress: Math.round(info.progress),
							message: `Downloading ${info.file ?? 'model'} (${Math.round(info.progress)}%)…`
						});
					} else if (info.status === 'ready') {
						postProgress({
							status: 'ready',
							message: 'Model ready.'
						});
					}
				}
			});

		try {
			return await createPipe(cachedDevice);
		} catch (err) {
			if (cachedDevice === 'webgpu') {
				cachedDevice = 'wasm';
				postProgress({
					status: 'loading',
					message: 'WebGPU unavailable for this model, falling back to WASM…'
				});
				return await createPipe('wasm');
			}
			cachedPipelinePromise = null;
			cachedModelId = null;
			throw err;
		}
	})();

	return cachedPipelinePromise;
}

async function handleRecognize(data: OnnxWorkerRequest): Promise<void> {
	try {
		const pipe = await getPipeline(data.modelId, data.id);

		const recognizingMsg: OnnxWorkerResponse = {
			type: 'progress',
			id: data.id,
			progress: {
				status: 'recognizing',
				message: `Recognizing formula (${cachedDevice.toUpperCase()})…`
			}
		};
		self.postMessage(recognizingMsg);

		const image = await RawImage.fromBlob(data.blob);
		const output = await pipe(image);

		const first = Array.isArray(output) ? output[0] : output;
		const rawText =
			first && typeof first === 'object' && 'generated_text' in first
				? String(first.generated_text ?? '')
				: '';

		const response: OnnxWorkerResponse = {
			type: 'result',
			id: data.id,
			rawText,
			device: cachedDevice
		};
		self.postMessage(response);
	} catch (err) {
		const response: OnnxWorkerResponse = {
			type: 'error',
			id: data.id,
			message: err instanceof Error ? err.message : 'ONNX inference failed.'
		};
		self.postMessage(response);
	}
}

self.addEventListener('message', (event: MessageEvent<OnnxWorkerRequest>) => {
	const data = event.data;
	if (!data || data.type !== 'recognize') return;
	void handleRecognize(data);
});
