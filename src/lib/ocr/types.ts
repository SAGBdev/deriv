export type OcrProviderId = 'mock' | 'ollama' | 'onnx-worker' | 'byok';

export interface OcrInput {
	blob: Blob;
	base64: string;
	dataUrl: string;
	width: number;
	height: number;
}

export interface OcrResult {
	latex: string;
	rawText: string;
	providerId: OcrProviderId;
	durationMs: number;
	note?: string;
}

export interface OcrProvider {
	readonly id: OcrProviderId;
	readonly label: string;
	recognize(input: OcrInput, signal?: AbortSignal): Promise<OcrResult>;
}
