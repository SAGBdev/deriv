export type OcrProviderId = 'mock' | 'ollama' | 'onnx-worker' | 'byok';

export type OcrModelSelection =
	| { providerId: 'onnx-worker'; onnxPresetId: string }
	| { providerId: 'ollama' }
	| { providerId: 'byok' }
	| { providerId: 'mock' };

export interface OcrModelOption {
	value: string;
	label: string;
	group: 'onnx' | 'providers';
	selection: OcrModelSelection;
}

export interface OcrInput {
	blob: Blob;
	base64?: string;
	dataUrl?: string;
	width: number;
	height: number;
}

export interface OcrProgress {
	status: 'loading' | 'downloading' | 'ready' | 'recognizing';
	file?: string;
	progress?: number;
	message: string;
}

export interface OcrResult {
	latex: string;
	rawText: string;
	providerId: OcrProviderId;
	durationMs: number;
	note?: string;
}

export interface OcrRecognizeOptions {
	signal?: AbortSignal;
	onProgress?: (progress: OcrProgress) => void;
	selection?: OcrModelSelection;
}

export interface OcrProvider {
	readonly id: OcrProviderId;
	readonly label: string;
	recognize(
		input: OcrInput,
		signalOrOptions?: AbortSignal | OcrRecognizeOptions
	): Promise<OcrResult>;
	dispose?: () => void;
}
