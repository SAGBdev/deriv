import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	compressCanvasForStorage,
	computeOcrStrokeWidth,
	decodeImageBlobToCanvas,
	exportRegionToPng
} from './export';
import type { Stroke } from './types';

afterEach(() => {
	vi.unstubAllGlobals();
});

function createMockCanvas() {
	const ctx = {
		fillStyle: '',
		strokeStyle: '',
		lineCap: 'round',
		lineJoin: 'round',
		lineWidth: 1,
		fillRect: vi.fn(),
		setTransform: vi.fn(),
		save: vi.fn(),
		restore: vi.fn(),
		beginPath: vi.fn(),
		rect: vi.fn(),
		clip: vi.fn(),
		drawImage: vi.fn(),
		moveTo: vi.fn(),
		lineTo: vi.fn(),
		quadraticCurveTo: vi.fn(),
		stroke: vi.fn(),
		arc: vi.fn(),
		fill: vi.fn()
	};

	const toDataURL = vi.fn(() => {
		throw new Error('toDataURL should not be called');
	});
	const toBlob = vi.fn((cb: BlobCallback, type?: string) => {
		cb(new Blob(['png-bytes'], { type: type ?? 'image/png' }));
	});

	const canvas = {
		width: 0,
		height: 0,
		getContext: vi.fn(() => ctx),
		toDataURL,
		toBlob
	};

	return { canvas, ctx, toDataURL, toBlob };
}

describe('single async PNG export', () => {
	it('exportRegionToPng calls canvas.toBlob once and never calls canvas.toDataURL', async () => {
		const { canvas, toBlob, toDataURL } = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn((tag: string) => {
				if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
				return canvas;
			})
		});

		const region = await exportRegionToPng([], { x: 0, y: 0, width: 100, height: 50 });

		expect(toBlob).toHaveBeenCalledTimes(1);
		expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png', undefined);
		expect(toDataURL).not.toHaveBeenCalled();
		expect(region.blob).toBeInstanceOf(Blob);
		expect(region.blob.type).toBe('image/png');
		expect(region.base64).toBeUndefined();
		expect(region.dataUrl).toBeUndefined();
		expect(region.width).toBeGreaterThan(0);
		expect(region.height).toBeGreaterThan(0);
	});

	it('preserves stroke style by default and applies generic stroke overrides when provided', async () => {
		const sampleStroke: Stroke = {
			id: 's1',
			color: '#123456',
			baseWidth: 7,
			bounds: { x: 10, y: 10, width: 20, height: 10 },
			points: [
				{ x: 10, y: 10, pressure: 0.5 },
				{ x: 30, y: 20, pressure: 0.5 }
			]
		};

		const defaultMock = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn(() => defaultMock.canvas)
		});
		await exportRegionToPng([sampleStroke], { x: 0, y: 0, width: 100, height: 100 });
		expect(defaultMock.ctx.strokeStyle).toBe('#123456');
		expect(defaultMock.ctx.lineWidth).toBeCloseTo(5.95, 6);

		const overrideMock = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn(() => overrideMock.canvas)
		});
		await exportRegionToPng(
			[sampleStroke],
			{ x: 0, y: 0, width: 100, height: 100 },
			{
				strokeColorOverride: '#000000',
				strokeWidthOverride: 3.5
			}
		);
		expect(overrideMock.ctx.strokeStyle).toBe('#000000');
		expect(overrideMock.ctx.lineWidth).toBeCloseTo(3.5, 6);
	});

	it('caps oversized zoomed-out export regions to MAX_EXPORT_EDGE (2048px)', async () => {
		const { canvas } = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn(() => canvas)
		});

		const region = await exportRegionToPng([], { x: 0, y: 0, width: 5000, height: 3000 });

		expect(region.width).toBeLessThanOrEqual(2048);
		expect(region.height).toBeLessThanOrEqual(2048);
		expect(region.width).toBe(2048);

		const hugeRegion = await exportRegionToPng([], {
			x: 0,
			y: 0,
			width: 500_000,
			height: 300_000
		});
		expect(hugeRegion.width).toBeLessThanOrEqual(2048);
		expect(hugeRegion.height).toBeLessThanOrEqual(2048);
		expect(hugeRegion.width).toBe(2048);
	});

	it('compressCanvasForStorage downscales above maxEdge and handles WebP, JPEG, and PNG fallbacks', async () => {
		const created: ReturnType<typeof createMockCanvas>[] = [];
		vi.stubGlobal('document', {
			createElement: vi.fn(() => {
				const mock = createMockCanvas();
				created.push(mock);
				return mock.canvas;
			})
		});

		// 1. Downscales > maxEdge and returns WebP when supported
		const source = createMockCanvas();
		source.canvas.width = 2800;
		source.canvas.height = 1400;
		const webpBlob = await compressCanvasForStorage(source.canvas as unknown as HTMLCanvasElement);
		expect(webpBlob.type).toBe('image/webp');
		expect(created[0].canvas.width).toBe(1400);
		expect(created[0].canvas.height).toBe(700);

		// 2. Falls back to JPEG over a white background when WebP returns wrong MIME type
		created.length = 0;
		const nonWebpSource = createMockCanvas();
		nonWebpSource.canvas.width = 200;
		nonWebpSource.canvas.height = 100;
		nonWebpSource.toBlob.mockImplementationOnce((cb: BlobCallback) => {
			cb(new Blob(['fallback'], { type: 'image/png' }));
		});
		const jpegBlob = await compressCanvasForStorage(
			nonWebpSource.canvas as unknown as HTMLCanvasElement
		);
		expect(jpegBlob.type).toBe('image/jpeg');
		expect(created[0].ctx.fillStyle).toBe('#ffffff');
		expect(created[0].ctx.fillRect).toHaveBeenCalledWith(0, 0, 200, 100);

		// 3. Falls back to PNG when both WebP and JPEG encoding fail
		created.length = 0;
		const pngOnlySource = createMockCanvas();
		pngOnlySource.canvas.width = 100;
		pngOnlySource.canvas.height = 50;
		pngOnlySource.toBlob.mockImplementationOnce((cb: BlobCallback) => cb(null));
		vi.stubGlobal('document', {
			createElement: vi.fn(() => {
				const mock = createMockCanvas();
				mock.toBlob.mockImplementationOnce((cb: BlobCallback) => cb(null));
				created.push(mock);
				return mock.canvas;
			})
		});
		const pngBlob = await compressCanvasForStorage(
			pngOnlySource.canvas as unknown as HTMLCanvasElement
		);
		expect(pngBlob.type).toBe('image/png');
	});

	it('decodes intersecting unhydrated images on demand from getImageBlob and closes temporary bitmaps', async () => {
		const { canvas, ctx } = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn((tag: string) => {
				if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
				return canvas;
			})
		});

		const mockBitmap = {
			width: 400,
			height: 200,
			close: vi.fn()
		};
		const createImageBitmapMock = vi.fn(() => Promise.resolve(mockBitmap));
		vi.stubGlobal('createImageBitmap', createImageBitmapMock);

		const visibleBlob = new Blob(['visible-img'], { type: 'image/webp' });
		const offscreenBlob = new Blob(['offscreen-img'], { type: 'image/webp' });
		const blobs = new Map<string, Blob>([
			['visible', visibleBlob],
			['offscreen', offscreenBlob]
		]);

		const region = await exportRegionToPng(
			[],
			{ x: 0, y: 0, width: 100, height: 50 },
			{ padding: 0, scale: 2 },
			[
				{ id: 'visible', rect: { x: 0, y: 0, width: 100, height: 50 } },
				{ id: 'offscreen', rect: { x: 500, y: 500, width: 100, height: 50 } }
			],
			(id) => blobs.get(id)
		);

		// Only the intersecting image is decoded, native scale 4x (400 / 100) is preserved
		expect(createImageBitmapMock).toHaveBeenCalledTimes(1);
		expect(createImageBitmapMock).toHaveBeenCalledWith(visibleBlob, {
			imageOrientation: 'from-image'
		});
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		expect(ctx.drawImage).toHaveBeenCalledWith(mockBitmap, 0, 0, 100, 50);
		expect(region.width).toBe(400);
		expect(region.height).toBe(200);
		expect(mockBitmap.close).toHaveBeenCalledTimes(1);
	});
});

describe('decodeImageBlobToCanvas', () => {
	function stubImageElement(naturalWidth: number, naturalHeight: number, width = 0, height = 0) {
		class MockImage {
			naturalWidth = naturalWidth;
			naturalHeight = naturalHeight;
			width = width;
			height = height;
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;

			set src(_value: string) {
				queueMicrotask(() => this.onload?.());
			}
		}

		const createObjectURL = vi.fn(() => 'blob:mock-image');
		const revokeObjectURL = vi.fn();
		vi.stubGlobal('Image', MockImage);
		vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
		return { createObjectURL, revokeObjectURL };
	}

	it('decodes via createImageBitmap with EXIF orientation and closes the bitmap after drawing', async () => {
		const { canvas, ctx } = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn((tag: string) => {
				if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
				return canvas;
			})
		});

		const mockBitmap = {
			width: 320,
			height: 180,
			close: vi.fn()
		};
		const createImageBitmapMock = vi.fn(() => Promise.resolve(mockBitmap));
		vi.stubGlobal('createImageBitmap', createImageBitmapMock);

		const blob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
		const decoded = await decodeImageBlobToCanvas(blob);

		expect(createImageBitmapMock).toHaveBeenCalledTimes(1);
		expect(createImageBitmapMock).toHaveBeenCalledWith(blob, { imageOrientation: 'from-image' });
		expect(decoded).toBe(canvas as unknown as HTMLCanvasElement);
		expect(canvas.width).toBe(320);
		expect(canvas.height).toBe(180);
		expect(ctx.drawImage).toHaveBeenCalledWith(mockBitmap, 0, 0, 320, 180);
		expect(mockBitmap.close).toHaveBeenCalledTimes(1);
	});

	it('falls back to HTMLImageElement when createImageBitmap is unavailable or throws', async () => {
		const { canvas, ctx } = createMockCanvas();
		const createElement = vi.fn((tag: string) => {
			if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
			return canvas;
		});
		vi.stubGlobal('document', { createElement });
		const { createObjectURL, revokeObjectURL } = stubImageElement(240, 120);

		const blob = new Blob(['svg-bytes'], { type: 'image/svg+xml' });

		// 1. Unavailable
		vi.stubGlobal('createImageBitmap', undefined);
		const fromUnavailable = await decodeImageBlobToCanvas(blob);
		expect(fromUnavailable).toBe(canvas as unknown as HTMLCanvasElement);
		expect(canvas.width).toBe(240);
		expect(canvas.height).toBe(120);
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		expect(createElement).toHaveBeenCalledTimes(1);
		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-image');

		// 2. Throws
		const throwingCreateImageBitmap = vi.fn(() => Promise.reject(new Error('not supported')));
		vi.stubGlobal('createImageBitmap', throwingCreateImageBitmap);
		const fromThrow = await decodeImageBlobToCanvas(blob);
		expect(throwingCreateImageBitmap).toHaveBeenCalledTimes(1);
		expect(fromThrow).toBe(canvas as unknown as HTMLCanvasElement);
		expect(ctx.drawImage).toHaveBeenCalledTimes(2);
		expect(revokeObjectURL).toHaveBeenCalledTimes(2);
	});

	it('rejects zero-dimension images in the HTMLImageElement fallback instead of clamping to 1x1', async () => {
		const { canvas } = createMockCanvas();
		const createElement = vi.fn(() => canvas);
		vi.stubGlobal('document', { createElement });
		vi.stubGlobal('createImageBitmap', undefined);
		const { revokeObjectURL } = stubImageElement(0, 0, 0, 0);

		const blob = new Blob(['empty'], { type: 'image/png' });
		await expect(decodeImageBlobToCanvas(blob)).rejects.toThrow(
			'Decoded screenshot image has invalid dimensions.'
		);
		expect(createElement).not.toHaveBeenCalled();
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-image');
	});
});

describe('computeOcrStrokeWidth', () => {
	it('scales OCR stroke width proportionally to capture height', () => {
		expect(computeOcrStrokeWidth(100)).toBeCloseTo(3.5, 6);
		expect(computeOcrStrokeWidth(140)).toBeCloseTo(4.9, 6);
	});

	it('clamps very small and very tall capture heights to safe bounds', () => {
		expect(computeOcrStrokeWidth(20)).toBe(2);
		expect(computeOcrStrokeWidth(400)).toBe(6);
	});

	it('returns fallback width for invalid heights', () => {
		expect(computeOcrStrokeWidth(0)).toBe(3.5);
		expect(computeOcrStrokeWidth(Number.NaN, 4)).toBe(4);
	});
});
