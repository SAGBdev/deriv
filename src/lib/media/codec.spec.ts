import { afterEach, describe, expect, it, vi } from 'vitest';
import { canvasToBlob, decodeImage, encodeSourceToBlob } from './codec.ts';

afterEach(() => {
	vi.unstubAllGlobals();
});

function stubImageElement(naturalWidth: number, naturalHeight: number, fail = false) {
	class MockImage {
		naturalWidth = naturalWidth;
		naturalHeight = naturalHeight;
		width = 0;
		height = 0;
		decoding = '';
		onload: (() => void) | null = null;
		onerror: (() => void) | null = null;

		set src(_value: string) {
			queueMicrotask(() => {
				if (fail) {
					this.onerror?.();
				} else {
					this.onload?.();
				}
			});
		}
	}

	const createObjectURL = vi.fn(() => 'blob:mock-media');
	const revokeObjectURL = vi.fn();
	vi.stubGlobal('Image', MockImage);
	vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
	return { createObjectURL, revokeObjectURL };
}

describe('decodeImage', () => {
	it('prefers createImageBitmap with EXIF orientation and closes bitmap on cleanup', async () => {
		const close = vi.fn();
		const bitmap = { width: 640, height: 480, close };
		const createImageBitmapMock = vi.fn(() => Promise.resolve(bitmap));
		vi.stubGlobal('createImageBitmap', createImageBitmapMock);

		const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
		const decoded = await decodeImage(blob);

		expect(createImageBitmapMock).toHaveBeenCalledWith(blob, { imageOrientation: 'from-image' });
		expect(decoded.source).toBe(bitmap);
		expect(decoded.width).toBe(640);
		expect(decoded.height).toBe(480);

		decoded.cleanup();
		expect(close).toHaveBeenCalledOnce();
	});

	it('closes zero-dimension ImageBitmap and falls back to HTMLImageElement', async () => {
		const close = vi.fn();
		vi.stubGlobal(
			'createImageBitmap',
			vi.fn(() => Promise.resolve({ width: 0, height: 0, close }))
		);
		const { createObjectURL, revokeObjectURL } = stubImageElement(320, 160);

		const decoded = await decodeImage(new Blob(['svg'], { type: 'image/svg+xml' }));

		expect(close).toHaveBeenCalledOnce();
		expect(createObjectURL).toHaveBeenCalledOnce();
		expect(decoded.width).toBe(320);
		expect(decoded.height).toBe(160);

		decoded.cleanup();
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-media');
	});

	it('rejects zero-dimension and broken fallback images and always revokes the object URL', async () => {
		vi.stubGlobal('createImageBitmap', undefined);
		const zeroMock = stubImageElement(0, 0);

		await expect(decodeImage(new Blob(['empty'], { type: 'image/png' }))).rejects.toThrow(
			'Decoded screenshot image has invalid dimensions.'
		);
		expect(zeroMock.revokeObjectURL).toHaveBeenCalledWith('blob:mock-media');

		const errorMock = stubImageElement(0, 0, true);
		await expect(decodeImage(new Blob(['corrupt'], { type: 'image/png' }))).rejects.toThrow(
			'Failed to decode screenshot image.'
		);
		expect(errorMock.revokeObjectURL).toHaveBeenCalledWith('blob:mock-media');
	});
});

describe('canvasToBlob and encodeSourceToBlob', () => {
	it('encodes via OffscreenCanvas with smoothing options when available', async () => {
		const outBlob = new Blob(['png'], { type: 'image/png' });
		const ctx = {
			imageSmoothingEnabled: false,
			imageSmoothingQuality: 'low' as ImageSmoothingQuality,
			drawImage: vi.fn()
		};
		const convertToBlob = vi.fn(() => Promise.resolve(outBlob));

		class MockOffscreenCanvas {
			width: number;
			height: number;
			convertToBlob = convertToBlob;
			constructor(width: number, height: number) {
				this.width = width;
				this.height = height;
			}
			getContext() {
				return ctx;
			}
		}
		vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);

		const result = await encodeSourceToBlob(
			{} as CanvasImageSource,
			{ sx: 1, sy: 2, sw: 30, sh: 20, dw: 15, dh: 10 },
			{ type: 'image/png', imageSmoothingEnabled: true, imageSmoothingQuality: 'high' }
		);

		expect(result).toBe(outBlob);
		expect(ctx.imageSmoothingEnabled).toBe(true);
		expect(ctx.imageSmoothingQuality).toBe('high');
		expect(ctx.drawImage).toHaveBeenCalledWith({}, 1, 2, 30, 20, 0, 0, 15, 10);
		expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/png' });
	});

	it('falls back to HTMLCanvasElement.toBlob when OffscreenCanvas is unavailable', async () => {
		vi.stubGlobal('OffscreenCanvas', undefined);
		const outBlob = new Blob(['webp'], { type: 'image/webp' });
		const ctx = {
			imageSmoothingEnabled: false,
			imageSmoothingQuality: 'low' as ImageSmoothingQuality,
			drawImage: vi.fn()
		};
		const toBlob = vi.fn((cb: BlobCallback) => cb(outBlob));
		const mockCanvas = {
			width: 0,
			height: 0,
			getContext: vi.fn(() => ctx),
			toBlob
		};
		vi.stubGlobal('document', {
			createElement: vi.fn(() => mockCanvas)
		});

		const result = await encodeSourceToBlob(
			{} as CanvasImageSource,
			{ sx: 0, sy: 0, sw: 100, sh: 50, dw: 50, dh: 25 },
			{ type: 'image/webp', quality: 0.8, imageSmoothingQuality: 'medium' }
		);

		expect(result).toBe(outBlob);
		expect(mockCanvas.width).toBe(50);
		expect(mockCanvas.height).toBe(25);
		expect(ctx.imageSmoothingQuality).toBe('medium');
		expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/webp', 0.8);
	});

	it('rejects when HTMLCanvasElement.toBlob returns null', async () => {
		const mockCanvas = {
			toBlob: vi.fn((cb: BlobCallback) => cb(null))
		} as unknown as HTMLCanvasElement;

		await expect(canvasToBlob(mockCanvas, 'image/png')).rejects.toThrow(
			'Failed to encode canvas as image/png blob.'
		);
	});
});
