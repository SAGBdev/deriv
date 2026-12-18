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

function bytesToExpectedBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
	}
	return btoa(binary);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('image-encoding in browser (FileReader)', () => {
	it('encodes binary blobs via FileReader, preserves image/png fallback, and caches per Blob', async () => {
		const readSpy = vi.spyOn(FileReader.prototype, 'readAsDataURL');
		const bytes = makeBinaryBytes(65_536);
		const expectedBase64 = bytesToExpectedBase64(bytes);

		const blob = new Blob([bytes]);
		const input: OcrInput = { blob, width: 256, height: 256 };

		const first = await resolveOcrImageBase64(input);
		const second = await resolveOcrImageBase64(input);
		const dataUrl = await resolveOcrImageDataUrl({ blob, width: 256, height: 256 });

		expect(first).toBe(expectedBase64);
		expect(second).toBe(expectedBase64);
		expect(dataUrl).toBe(`data:image/png;base64,${expectedBase64}`);
		expect(readSpy).toHaveBeenCalledTimes(1);
		expect(input.base64).toBeUndefined();
		expect(input.dataUrl).toBeUndefined();
	});

	it('short-circuits empty blobs without invoking FileReader', async () => {
		const readSpy = vi.spyOn(FileReader.prototype, 'readAsDataURL');
		const input: OcrInput = { blob: new Blob([]), width: 0, height: 0 };

		expect(await resolveOcrImageBase64(input)).toBe('');
		expect(await resolveOcrImageDataUrl(input)).toBe('data:image/png;base64,');
		expect(readSpy).not.toHaveBeenCalled();
	});

	it('aborts in-flight FileReader reads cleanly and allows subsequent retries', async () => {
		const bytes = makeBinaryBytes(256 * 1024);
		const expectedBase64 = bytesToExpectedBase64(bytes);
		const blob = new Blob([bytes], { type: 'image/png' });
		const input: OcrInput = { blob, width: 512, height: 512 };

		const controller = new AbortController();
		const abortSpy = vi.spyOn(FileReader.prototype, 'abort');
		const inFlight = resolveOcrImageBase64(input, controller.signal);
		controller.abort();

		await expect(inFlight).rejects.toMatchObject({ name: 'AbortError' });
		expect(abortSpy).toHaveBeenCalledTimes(1);

		const retry = await resolveOcrImageBase64(input);
		expect(retry).toBe(expectedBase64);
	});
});
