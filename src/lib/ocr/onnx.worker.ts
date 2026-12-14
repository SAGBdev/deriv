import {
	cat,
	env,
	pipeline,
	PreTrainedTokenizer,
	RawImage,
	Tensor,
	VisionEncoderDecoderModel,
	type ImageToTextPipeline
} from '@huggingface/transformers';
import { FORMULANET_SIZE, preprocessBlobForFormulaNet } from './preprocess';
import type { OcrProgress } from './types';

export type OnnxRunnerMode = 'formulanet' | 'pipeline';
export type OnnxDtype = 'fp32' | 'fp16' | 'q8' | 'q4';

export interface OnnxWorkerRequest {
	type: 'recognize';
	id: number;
	modelId: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	subfolder?: string;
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

env.allowLocalModels = import.meta.env.DEV;
env.localModelPath = '/models/';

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

let cachedKey: string | null = null;
let cachedRunnerPromise: Promise<LoadedRunner> | null = null;

function createProgressCallback(requestId: number) {
	return (info: { status?: string; file?: string; progress?: number }) => {
		if (info.status === 'progress' && typeof info.progress === 'number') {
			const msg: OnnxWorkerResponse = {
				type: 'progress',
				id: requestId,
				progress: {
					status: 'downloading',
					file: info.file,
					progress: Math.round(info.progress),
					message: `Loading ${info.file ?? 'model'} (${Math.round(info.progress)}%)…`
				}
			};
			self.postMessage(msg);
		} else if (info.status === 'ready') {
			const msg: OnnxWorkerResponse = {
				type: 'progress',
				id: requestId,
				progress: {
					status: 'ready',
					message: 'Model ready.'
				}
			};
			self.postMessage(msg);
		}
	};
}

function loadRunner(
	modelId: string,
	runner: OnnxRunnerMode,
	dtype: OnnxDtype,
	subfolder: string | undefined,
	requestId: number
): Promise<LoadedRunner> {
	const key = `${runner}:${modelId}:${dtype}:${subfolder ?? 'onnx'}`;
	if (cachedRunnerPromise && cachedKey === key) {
		return cachedRunnerPromise;
	}

	cachedKey = key;
	cachedRunnerPromise = (async () => {
		const loadingMsg: OnnxWorkerResponse = {
			type: 'progress',
			id: requestId,
			progress: {
				status: 'loading',
				message: `Loading ${modelId} (WASM)…`
			}
		};
		self.postMessage(loadingMsg);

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
				return { kind: 'formulanet' as const, model, tokenizer, device: 'wasm' as const };
			}

			const pipe = await pipeline('image-to-text', modelId, {
				device: 'wasm',
				dtype,
				...subfolderOpt,
				progress_callback
			});
			return { kind: 'pipeline' as const, pipe, device: 'wasm' as const };
		} catch (err) {
			cachedRunnerPromise = null;
			cachedKey = null;
			throw err;
		}
	})();

	return cachedRunnerPromise;
}

async function handleRecognize(data: OnnxWorkerRequest): Promise<void> {
	try {
		const loaded = await loadRunner(data.modelId, data.runner, data.dtype, data.subfolder, data.id);

		const recognizingMsg: OnnxWorkerResponse = {
			type: 'progress',
			id: data.id,
			progress: {
				status: 'recognizing',
				message: `Recognizing formula (${loaded.device.toUpperCase()})…`
			}
		};
		self.postMessage(recognizingMsg);

		let rawText = '';

		if (loaded.kind === 'formulanet') {
			const normalized = await preprocessBlobForFormulaNet(data.blob);
			const singleChannel = new Tensor('float32', normalized, [
				1,
				1,
				FORMULANET_SIZE,
				FORMULANET_SIZE
			]);
			const pixelValues = cat([singleChannel, singleChannel, singleChannel], 1);

			const outputs = await loaded.model.generate({
				inputs: pixelValues,
				max_new_tokens: 256
			});
			const decoded = loaded.tokenizer.batch_decode(outputs as Tensor, {
				skip_special_tokens: true
			});
			rawText = decoded[0] ?? '';
		} else {
			const image = await RawImage.fromBlob(data.blob);
			const output = await loaded.pipe(image, { max_new_tokens: 256 });
			const first = Array.isArray(output) ? output[0] : output;
			rawText =
				first && typeof first === 'object' && 'generated_text' in first
					? String(first.generated_text ?? '')
					: '';
		}

		const response: OnnxWorkerResponse = {
			type: 'result',
			id: data.id,
			rawText,
			device: loaded.device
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
