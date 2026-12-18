import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveOcrImageBase64, resolveOcrImageDataUrl } from './image-encoding';
import type { OcrInput } from './types';

function makeBinaryBytes(length: number): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(length);
	for (let i = 0; i < length; i++) {
		bytes[i] = (i * 31 + 17) & 0xff;
	}
	return bytes;
}

class MockFileReader extends EventTarget {
	static instances: MockFileReader[] = [];
	static mode: 'auto-load' | 'manual' | 'error' = 'auto-load';
	static dataUrlPrefix = 'data:application/octet-stream;base64,';

	result: string | ArrayBuffer | null = null;
	error: DOMException | null = null;
	aborted = false;
	readBlob: Blob | null = null;

	constructor() {
		super();
		MockFileReader.instances.push(this);
	}

	readAsDataURL(blob: Blob): void {
		this.readBlob = blob;
		if (MockFileReader.mode === 'auto-load') {
			void blob.arrayBuffer().then((buffer) => {
				if (this.aborted) return;
				this.result = `${MockFileReader.dataUrlPrefix}${Buffer.from(buffer).toString('base64')}`;
				this.dispatchEvent(new Event('load'));
			});
		} else if (MockFileReader.mode === 'error') {
			queueMicrotask(() => {
				if (this.aborted) return;
				this.error = new DOMException('Read failed', 'NotReadableError');
				this.dispatchEvent(new Event('error'));
			});
		}
	}

	abort(): void {
		this.aborted = true;
		this.dispatchEvent(new Event('abort'));
	}

	completeWith(dataUrl: string): void {
		if (this.aborted) return;
		this.result = dataUrl;
		this.dispatchEvent(new Event('load'));
	}
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	MockFileReader.instances = [];
	MockFileReader.mode = 'auto-load';
	MockFileReader.dataUrlPrefix = 'data:application/octet-stream;base64,';
});

describe('resolveOcrImageBase64 and resolveOcrImageDataUrl', () => {
	it('reuses pre-populated base64 and dataUrl fields without reading the blob', async () => {
		const blob = new Blob(['unused'], { type: 'image/png' });
		const arrayBufferSpy = vi.spyOn(blob, 'arrayBuffer');

		const withBase64: OcrInput = {
			blob,
			base64: 'cHJlcG9wdWxhdGVk',
			width: 100,
			height: 50
		};
		expect(await resolveOcrImageBase64(withBase64)).toBe('cHJlcG9wdWxhdGVk');
		expect(await resolveOcrImageDataUrl(withBase64)).toBe('data:image/png;base64,cHJlcG9wdWxhdGVk');

		const withDataUrl: OcrInput = {
			blob,
			dataUrl: 'data:image/webp;base64,d2VicA==',
			width: 100,
			height: 50
		};
		expect(await resolveOcrImageBase64(withDataUrl)).toBe('d2VicA==');
		expect(await resolveOcrImageDataUrl(withDataUrl)).toBe('data:image/webp;base64,d2VicA==');
		expect(arrayBufferSpy).not.toHaveBeenCalled();
	});

	it('short-circuits empty blobs without reading or encoding', async () => {
		const emptyBlob = new Blob([], { type: 'image/png' });
		const arrayBufferSpy = vi.spyOn(emptyBlob, 'arrayBuffer');
		const input: OcrInput = { blob: emptyBlob, width: 0, height: 0 };

		expect(await resolveOcrImageBase64(input)).toBe('');
		expect(await resolveOcrImageDataUrl(input)).toBe('data:image/png;base64,');
		expect(arrayBufferSpy).not.toHaveBeenCalled();
	});

	it('encodes binary blobs accurately and falls back to image/png when blob.type is empty', async () => {
		const bytes = makeBinaryBytes(70_000);
		const expectedBase64 = Buffer.from(bytes).toString('base64');

		const untypedInput: OcrInput = {
			blob: new Blob([bytes]),
			width: 300,
			height: 200
		};
		expect(await resolveOcrImageBase64(untypedInput)).toBe(expectedBase64);
		expect(await resolveOcrImageDataUrl(untypedInput)).toBe(
			`data:image/png;base64,${expectedBase64}`
		);

		const jpegInput: OcrInput = {
			blob: new Blob([bytes], { type: 'image/jpeg' }),
			width: 300,
			height: 200
		};
		expect(await resolveOcrImageDataUrl(jpegInput)).toBe(
			`data:image/jpeg;base64,${expectedBase64}`
		);
	});

	it('caches encoded base64 per Blob in WeakMap without mutating input', async () => {
		const bytes = makeBinaryBytes(1024);
		const expectedBase64 = Buffer.from(bytes).toString('base64');
		const blob = new Blob([bytes], { type: 'image/png' });
		const arrayBufferSpy = vi.spyOn(blob, 'arrayBuffer');

		const firstInput: OcrInput = { blob, width: 64, height: 64 };
		const secondInput: OcrInput = { blob, width: 64, height: 64 };

		const first = await resolveOcrImageBase64(firstInput);
		const second = await resolveOcrImageBase64(firstInput);
		const third = await resolveOcrImageBase64(secondInput);
		const dataUrl = await resolveOcrImageDataUrl(secondInput);

		expect(first).toBe(expectedBase64);
		expect(second).toBe(expectedBase64);
		expect(third).toBe(expectedBase64);
		expect(dataUrl).toBe(`data:image/png;base64,${expectedBase64}`);
		expect(arrayBufferSpy).toHaveBeenCalledTimes(1);
		expect(firstInput.base64).toBeUndefined();
		expect(firstInput.dataUrl).toBeUndefined();
		expect(secondInput.base64).toBeUndefined();
		expect(secondInput.dataUrl).toBeUndefined();
	});

	it('falls back to bytesToBase64 when FileReader, toBase64, and Buffer are unavailable', async () => {
		const bytes = makeBinaryBytes(40_000);
		const expectedBase64 = Buffer.from(bytes).toString('base64');

		const originalToBase64 = (Uint8Array.prototype as { toBase64?: () => string }).toBase64;
		if (originalToBase64 !== undefined) {
			Object.defineProperty(Uint8Array.prototype, 'toBase64', {
				value: undefined,
				configurable: true,
				writable: true
			});
		}
		vi.stubGlobal('Buffer', undefined);

		try {
			const input: OcrInput = {
				blob: new Blob([bytes], { type: 'image/png' }),
				width: 200,
				height: 200
			};
			expect(await resolveOcrImageBase64(input)).toBe(expectedBase64);
		} finally {
			if (originalToBase64 !== undefined) {
				Object.defineProperty(Uint8Array.prototype, 'toBase64', {
					value: originalToBase64,
					configurable: true,
					writable: true
				});
			}
		}
	});

	it('uses FileReader when available, normalizes empty blob.type to image/png, and caches hits', async () => {
		vi.stubGlobal('FileReader', MockFileReader);
		MockFileReader.dataUrlPrefix = 'data:application/octet-stream;base64,';

		const bytes = makeBinaryBytes(512);
		const expectedBase64 = Buffer.from(bytes).toString('base64');
		const blob = new Blob([bytes]);
		const input: OcrInput = { blob, width: 32, height: 16 };

		const first = await resolveOcrImageBase64(input);
		const second = await resolveOcrImageBase64(input);
		const dataUrl = await resolveOcrImageDataUrl(input);

		expect(first).toBe(expectedBase64);
		expect(second).toBe(expectedBase64);
		expect(dataUrl).toBe(`data:image/png;base64,${expectedBase64}`);
		expect(MockFileReader.instances).toHaveLength(1);
		expect(input.base64).toBeUndefined();
		expect(input.dataUrl).toBeUndefined();
	});

	it('rejects pre-aborted signals before reading or returning cached entries', async () => {
		const blob = new Blob(['png'], { type: 'image/png' });
		const input: OcrInput = { blob, width: 10, height: 10 };

		// Populate cache first
		expect(await resolveOcrImageBase64(input)).toBe('cG5n');

		const controller = new AbortController();
		controller.abort();

		await expect(resolveOcrImageBase64(input, controller.signal)).rejects.toMatchObject({
			name: 'AbortError'
		});
		await expect(resolveOcrImageDataUrl(input, controller.signal)).rejects.toMatchObject({
			name: 'AbortError'
		});

		const emptyController = new AbortController();
		emptyController.abort();
		await expect(
			resolveOcrImageBase64({ blob: new Blob([]), width: 0, height: 0 }, emptyController.signal)
		).rejects.toMatchObject({ name: 'AbortError' });
	});

	it('aborts an in-flight FileReader read, cleans up listeners, and does not poison retries', async () => {
		vi.stubGlobal('FileReader', MockFileReader);
		MockFileReader.mode = 'manual';

		const blob = new Blob(['hello-ocr'], { type: 'image/png' });
		const input: OcrInput = { blob, width: 40, height: 20 };

		const controller = new AbortController();
		const removeListenerSpy = vi.spyOn(controller.signal, 'removeEventListener');

		const inFlight = resolveOcrImageBase64(input, controller.signal);
		expect(MockFileReader.instances).toHaveLength(1);

		controller.abort();

		await expect(inFlight).rejects.toMatchObject({ name: 'AbortError' });
		expect(MockFileReader.instances[0].aborted).toBe(true);
		expect(removeListenerSpy).toHaveBeenCalledWith('abort', expect.any(Function));

		// Subsequent retry on the same Blob succeeds cleanly and populates the cache
		MockFileReader.mode = 'auto-load';
		const retryResult = await resolveOcrImageBase64(input);
		expect(retryResult).toBe(Buffer.from('hello-ocr').toString('base64'));
		expect(MockFileReader.instances).toHaveLength(2);

		// Cache hit after successful retry
		const cachedResult = await resolveOcrImageBase64(input);
		expect(cachedResult).toBe(retryResult);
		expect(MockFileReader.instances).toHaveLength(2);
	});

	it('removes abort listener on FileReader load and error without caching errors', async () => {
		vi.stubGlobal('FileReader', MockFileReader);
		MockFileReader.mode = 'error';

		const blob = new Blob(['retry-after-error'], { type: 'image/png' });
		const input: OcrInput = { blob, width: 40, height: 20 };

		const errorController = new AbortController();
		const errorRemoveSpy = vi.spyOn(errorController.signal, 'removeEventListener');
		await expect(resolveOcrImageBase64(input, errorController.signal)).rejects.toThrow(
			/Read failed/
		);
		expect(errorRemoveSpy).toHaveBeenCalledWith('abort', expect.any(Function));

		MockFileReader.mode = 'auto-load';
		const okController = new AbortController();
		const okRemoveSpy = vi.spyOn(okController.signal, 'removeEventListener');
		const encoded = await resolveOcrImageBase64(input, okController.signal);
		expect(encoded).toBe(Buffer.from('retry-after-error').toString('base64'));
		expect(okRemoveSpy).toHaveBeenCalledWith('abort', expect.any(Function));
	});
});
