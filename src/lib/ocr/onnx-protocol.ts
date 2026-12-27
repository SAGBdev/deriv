import { isRecord } from './http';
import type { OcrProgress } from './types';

export type OnnxRunnerMode = 'formulanet' | 'pipeline';
export type OnnxDtype = 'fp32' | 'fp16' | 'q8' | 'q4';
export type OnnxDevice = 'webgpu' | 'wasm';
export type OnnxDevicePreference = 'auto' | OnnxDevice;

export interface OnnxRecognizeRequest {
	type: 'recognize';
	id: number;
	modelId: string;
	runner: OnnxRunnerMode;
	dtype: OnnxDtype;
	preferredDevices?: readonly OnnxDevice[];
	devicePreference?: OnnxDevicePreference;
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
			device: OnnxDevice;
	  }
	| {
			type: 'error';
			id: number;
			message: string;
	  };

function isFiniteInteger(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

export function isOnnxRunnerMode(value: unknown): value is OnnxRunnerMode {
	return value === 'formulanet' || value === 'pipeline';
}

export function isOnnxDtype(value: unknown): value is OnnxDtype {
	return value === 'fp32' || value === 'fp16' || value === 'q8' || value === 'q4';
}

export function isOnnxDevice(value: unknown): value is OnnxDevice {
	return value === 'webgpu' || value === 'wasm';
}

export function isOnnxDevicePreference(value: unknown): value is OnnxDevicePreference {
	return value === 'auto' || isOnnxDevice(value);
}

function isOcrProgressStatus(value: unknown): value is OcrProgress['status'] {
	return (
		value === 'loading' || value === 'downloading' || value === 'ready' || value === 'recognizing'
	);
}

function parseOcrProgress(value: unknown): OcrProgress | null {
	if (!isRecord(value)) return null;
	if (!isOcrProgressStatus(value.status)) return null;
	if (typeof value.message !== 'string') return null;
	if (value.file !== undefined && typeof value.file !== 'string') return null;
	if (
		value.progress !== undefined &&
		(typeof value.progress !== 'number' || !Number.isFinite(value.progress))
	) {
		return null;
	}
	return {
		status: value.status,
		message: value.message,
		...(value.file !== undefined ? { file: value.file } : {}),
		...(value.progress !== undefined ? { progress: value.progress } : {})
	};
}

export function extractOnnxMessageId(value: unknown): number | null {
	if (!isRecord(value)) return null;
	return isFiniteInteger(value.id) ? value.id : null;
}

export function parseOnnxWorkerRequest(value: unknown): OnnxWorkerRequest | null {
	if (!isRecord(value)) return null;
	if (!isFiniteInteger(value.id)) return null;

	if (value.type === 'cancel') {
		return { type: 'cancel', id: value.id };
	}

	if (value.type !== 'recognize') return null;

	if (typeof value.modelId !== 'string' || value.modelId.trim().length === 0) return null;
	if (!isOnnxRunnerMode(value.runner)) return null;
	if (!isOnnxDtype(value.dtype)) return null;
	if (typeof Blob === 'undefined' || !(value.blob instanceof Blob)) return null;

	let preferredDevices: OnnxDevice[] | undefined;
	if (value.preferredDevices !== undefined) {
		if (
			!Array.isArray(value.preferredDevices) ||
			!value.preferredDevices.every((item) => isOnnxDevice(item))
		) {
			return null;
		}
		preferredDevices = value.preferredDevices;
	}

	if (value.devicePreference !== undefined && !isOnnxDevicePreference(value.devicePreference)) {
		return null;
	}
	if (value.subfolder !== undefined && typeof value.subfolder !== 'string') return null;
	if (value.grayscale !== undefined && typeof value.grayscale !== 'boolean') return null;

	return {
		type: 'recognize',
		id: value.id,
		modelId: value.modelId,
		runner: value.runner,
		dtype: value.dtype,
		...(preferredDevices !== undefined ? { preferredDevices } : {}),
		...(value.devicePreference !== undefined ? { devicePreference: value.devicePreference } : {}),
		...(value.subfolder !== undefined ? { subfolder: value.subfolder } : {}),
		...(value.grayscale !== undefined ? { grayscale: value.grayscale } : {}),
		blob: value.blob
	};
}

export function parseOnnxWorkerResponse(value: unknown): OnnxWorkerResponse | null {
	if (!isRecord(value)) return null;
	if (!isFiniteInteger(value.id)) return null;

	if (value.type === 'progress') {
		const progress = parseOcrProgress(value.progress);
		if (!progress) return null;
		return { type: 'progress', id: value.id, progress };
	}

	if (value.type === 'result') {
		if (typeof value.rawText !== 'string') return null;
		if (!isOnnxDevice(value.device)) return null;
		return { type: 'result', id: value.id, rawText: value.rawText, device: value.device };
	}

	if (value.type === 'error') {
		if (typeof value.message !== 'string') return null;
		return { type: 'error', id: value.id, message: value.message };
	}

	return null;
}
