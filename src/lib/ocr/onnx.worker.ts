import {
	cat,
	env,
	PreTrainedTokenizer,
	Tensor,
	VisionEncoderDecoderModel
} from '@huggingface/transformers';
import { FORMULANET_SIZE, preprocessBlobForFormulaNet } from './preprocess';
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

interface LoadedModel {
	model: VisionEncoderDecoderModel;
	tokenizer: PreTrainedTokenizer;
	device: 'webgpu' | 'wasm';
}

let cachedModelId: string | null = null;
let cachedLoadPromise: Promise<LoadedModel> | null = null;

function loadModel(modelId: string, requestId: number): Promise<LoadedModel> {
	if (cachedLoadPromise && cachedModelId === modelId) {
		return cachedLoadPromise;
	}

	cachedModelId = modelId;
	cachedLoadPromise = (async () => {
		const postProgress = (progress: OcrProgress) => {
			const msg: OnnxWorkerResponse = { type: 'progress', id: requestId, progress };
			self.postMessage(msg);
		};

		postProgress({
			status: 'loading',
			message: `Loading ${modelId} (WASM)…`
		});

		try {
			const [model, tokenizer] = await Promise.all([
				VisionEncoderDecoderModel.from_pretrained(modelId, {
					dtype: 'fp32',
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
				}),
				PreTrainedTokenizer.from_pretrained(modelId)
			]);

			return { model, tokenizer, device: 'wasm' as const };
		} catch (err) {
			cachedLoadPromise = null;
			cachedModelId = null;
			throw err;
		}
	})();

	return cachedLoadPromise;
}

async function handleRecognize(data: OnnxWorkerRequest): Promise<void> {
	try {
		const { model, tokenizer, device } = await loadModel(data.modelId, data.id);

		const recognizingMsg: OnnxWorkerResponse = {
			type: 'progress',
			id: data.id,
			progress: {
				status: 'recognizing',
				message: `Recognizing formula (${device.toUpperCase()})…`
			}
		};
		self.postMessage(recognizingMsg);

		const normalized = await preprocessBlobForFormulaNet(data.blob);
		const singleChannel = new Tensor('float32', normalized, [
			1,
			1,
			FORMULANET_SIZE,
			FORMULANET_SIZE
		]);
		const pixelValues = cat([singleChannel, singleChannel, singleChannel], 1);

		const outputs = await model.generate({
			inputs: pixelValues,
			max_new_tokens: 256
		});

		const decoded = tokenizer.batch_decode(outputs as Tensor, {
			skip_special_tokens: true
		});
		const rawText = decoded[0] ?? '';

		const response: OnnxWorkerResponse = {
			type: 'result',
			id: data.id,
			rawText,
			device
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
