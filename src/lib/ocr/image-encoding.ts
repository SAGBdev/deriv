import type { OcrInput } from './types';

const CHUNK_SIZE = 0x8000;
const blobBase64Cache = new WeakMap<Blob, string>();

type Uint8ArrayWithToBase64 = Uint8Array & {
	toBase64?: () => string;
};

type GlobalWithBuffer = typeof globalThis & {
	Buffer?: {
		from(arrayBuffer: ArrayBuffer): { toString(encoding: 'base64'): string };
	};
};

function createAbortError(): DOMException {
	return new DOMException('OCR aborted', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw createAbortError();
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

function encodeBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer) as Uint8ArrayWithToBase64;
	if (typeof bytes.toBase64 === 'function') {
		return bytes.toBase64();
	}
	const NodeBuffer = (globalThis as GlobalWithBuffer).Buffer;
	if (typeof NodeBuffer?.from === 'function') {
		return NodeBuffer.from(buffer).toString('base64');
	}
	return bytesToBase64(bytes);
}

function readBlobAsBase64WithFileReader(blob: Blob, signal?: AbortSignal): Promise<string> {
	return new Promise<string>((resolve, reject) => {
		if (signal?.aborted) {
			reject(createAbortError());
			return;
		}

		const reader = new FileReader();
		let settled = false;

		const cleanup = () => {
			reader.removeEventListener('load', onLoad);
			reader.removeEventListener('error', onError);
			reader.removeEventListener('abort', onReaderAbort);
			signal?.removeEventListener('abort', onSignalAbort);
		};

		const onLoad = () => {
			if (settled) return;
			settled = true;
			cleanup();
			if (signal?.aborted) {
				reject(createAbortError());
				return;
			}
			const { result } = reader;
			if (typeof result !== 'string') {
				reject(new Error('Unexpected FileReader result while encoding OCR image'));
				return;
			}
			const commaIndex = result.indexOf(',');
			resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
		};

		const onError = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(reader.error ?? new Error('Failed to encode OCR image blob'));
		};

		const onReaderAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(createAbortError());
		};

		const onSignalAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reader.abort();
			reject(createAbortError());
		};

		reader.addEventListener('load', onLoad);
		reader.addEventListener('error', onError);
		reader.addEventListener('abort', onReaderAbort);
		signal?.addEventListener('abort', onSignalAbort, { once: true });

		try {
			reader.readAsDataURL(blob);
		} catch (err) {
			if (!settled) {
				settled = true;
				cleanup();
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		}
	});
}

/**
 * Resolves a base64-encoded image string from an `OcrInput`, reusing an
 * existing `base64` or `dataUrl` field if present and otherwise encoding
 * `input.blob` asynchronously on demand (with per-Blob WeakMap caching).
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

	const cached = blobBase64Cache.get(input.blob);
	if (cached !== undefined) {
		return cached;
	}

	if (input.blob.size === 0) {
		return '';
	}

	let base64: string;
	if (typeof FileReader === 'function') {
		base64 = await readBlobAsBase64WithFileReader(input.blob, signal);
	} else {
		const buffer = await input.blob.arrayBuffer();
		throwIfAborted(signal);
		base64 = encodeBufferToBase64(buffer);
	}

	throwIfAborted(signal);
	blobBase64Cache.set(input.blob, base64);
	return base64;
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
