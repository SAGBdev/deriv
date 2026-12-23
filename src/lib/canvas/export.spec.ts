import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportRegionToPng, loadImageBlobAsRegion } from './export';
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

	it('loadImageBlobAsRegion calls canvas.toBlob once and never calls canvas.toDataURL', async () => {
		const { canvas, toBlob, toDataURL } = createMockCanvas();
		vi.stubGlobal('document', {
			createElement: vi.fn((tag: string) => {
				if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
				return canvas;
			})
		});

		const createObjectURL = vi.fn(() => 'blob:mock-image');
		const revokeObjectURL = vi.fn();
		vi.stubGlobal('URL', {
			createObjectURL,
			revokeObjectURL
		});

		class MockImage {
			naturalWidth = 320;
			naturalHeight = 160;
			width = 320;
			height = 160;
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;

			set src(_value: string) {
				queueMicrotask(() => this.onload?.());
			}
		}
		vi.stubGlobal('Image', MockImage);

		const loaded = await loadImageBlobAsRegion(new Blob(['src'], { type: 'image/png' }));

		expect(toBlob).toHaveBeenCalledTimes(1);
		expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png', undefined);
		expect(toDataURL).not.toHaveBeenCalled();
		expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-image');
		expect(loaded.region.blob).toBeInstanceOf(Blob);
		expect(loaded.region.base64).toBeUndefined();
		expect(loaded.region.dataUrl).toBeUndefined();
		expect(loaded.region.width).toBe(320);
		expect(loaded.region.height).toBe(160);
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
