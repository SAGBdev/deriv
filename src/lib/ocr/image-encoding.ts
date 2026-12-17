import type { OcrInput } from './types';

const CHUNK_SIZE = 0x8000;

function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw new DOMException('OCR aborted', 'AbortError');
	}
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
		const chunk = bytes.subarray(offset, offset + CHUNK_SIZE);
		binary += String.fromCharCode(...chunk);
	}
	return btoa(binary);
}

/**
 * Resolves a base64-encoded image string from an `OcrInput`, reusing an
 * existing `base64` or `dataUrl` field if present and otherwise encoding
 * `input.blob` asynchronously on demand.
 */
export async function resolveOcrImageBase64(
	input: OcrInput,
	signal?: AbortSignal
): Promise<string> {
	throwIfAborted(signal);

	if (input.base64 !== undefined) {
		return input.base64;
	}

	if (input.dataUrl !== undefined) {
		const commaIndex = input.dataUrl.indexOf(',');
		return commaIndex >= 0 ? input.dataUrl.slice(commaIndex + 1) : input.dataUrl;
	}

	const buffer = await input.blob.arrayBuffer();
	throwIfAborted(signal);

	return bytesToBase64(new Uint8Array(buffer));
}

/**
 * Resolves a `data:<mime>;base64,...` URL from an `OcrInput`, reusing an
 * existing `dataUrl` field if present and otherwise deriving it lazily from
 * `input.base64` or `input.blob`.
 */
export async function resolveOcrImageDataUrl(
	input: OcrInput,
	signal?: AbortSignal
): Promise<string> {
	throwIfAborted(signal);

	if (input.dataUrl !== undefined) {
		return input.dataUrl;
	}

	const base64 = await resolveOcrImageBase64(input, signal);
	throwIfAborted(signal);

	const mimeType = input.blob.type || 'image/png';
	return `data:${mimeType};base64,${base64}`;
}
