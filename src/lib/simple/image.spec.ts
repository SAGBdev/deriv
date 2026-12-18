import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	clampNormalizedRect,
	computeCropGeometry,
	cropAndResizeForOcr,
	MAX_OCR_EDGE
} from './image.ts';

describe('clampNormalizedRect', () => {
	it('clamps out-of-bounds and negative coordinates to [0, 1]', () => {
		expect(clampNormalizedRect({ x: -0.2, y: 0.25, width: 1.5, height: 0.5 })).toEqual({
			x: 0,
			y: 0.25,
			width: 1,
			height: 0.5
		});
	});

	it('normalizes inverted negative width/height rects', () => {
		const rect = clampNormalizedRect({ x: 0.8, y: 0.7, width: -0.3, height: -0.2 });
		expect(rect.x).toBeCloseTo(0.5);
		expect(rect.y).toBeCloseTo(0.5);
		expect(rect.width).toBeCloseTo(0.3);
		expect(rect.height).toBeCloseTo(0.2);
	});
});

describe('computeCropGeometry', () => {
	it('preserves full image dimensions without resizing when within maxEdge', () => {
		const geom = computeCropGeometry(1200, 800, null);
		expect(geom).toEqual({
			sx: 0,
			sy: 0,
			sw: 1200,
			sh: 800,
			dw: 1200,
			dh: 800,
			isFullImage: true,
			needsResize: false
		});
	});

	it('downscales oversized landscape and portrait images proportionally to MAX_OCR_EDGE', () => {
		const landscape = computeCropGeometry(3200, 1600, null, MAX_OCR_EDGE);
		expect(landscape.dw).toBe(1600);
		expect(landscape.dh).toBe(800);
		expect(landscape.isFullImage).toBe(true);
		expect(landscape.needsResize).toBe(true);

		const portrait = computeCropGeometry(1500, 3000, null, MAX_OCR_EDGE);
		expect(portrait.dw).toBe(800);
		expect(portrait.dh).toBe(1600);
		expect(portrait.needsResize).toBe(true);
	});

	it('maps normalized crop coordinates to integer pixels and downscales cropped region if still huge', () => {
		const cropped = computeCropGeometry(
			4000,
			2000,
			{ x: 0.25, y: 0.1, width: 0.5, height: 0.4 },
			1600
		);
		expect(cropped.sx).toBe(1000);
		expect(cropped.sy).toBe(200);
		expect(cropped.sw).toBe(2000);
		expect(cropped.sh).toBe(800);
		expect(cropped.dw).toBe(1600);
		expect(cropped.dh).toBe(640);
		expect(cropped.isFullImage).toBe(false);
		expect(cropped.needsResize).toBe(true);
	});

	it('treats a full-bounds [0,0,1,1] normalized rect as full image', () => {
		const full = computeCropGeometry(800, 600, { x: 0, y: 0, width: 1, height: 1 });
		expect(full.isFullImage).toBe(true);
		expect(full.needsResize).toBe(false);
		expect(full.dw).toBe(800);
		expect(full.dh).toBe(600);
	});
});

describe('cropAndResizeForOcr', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('passes through the original blob untouched when full image is already within maxEdge', async () => {
		const close = vi.fn();
		const createImageBitmapMock = vi.fn().mockResolvedValue({
			width: 960,
			height: 540,
			close
		});
		vi.stubGlobal('createImageBitmap', createImageBitmapMock);

		const originalBlob = new Blob(['png-bytes'], { type: 'image/png' });
		const result = await cropAndResizeForOcr(originalBlob, null, 1600);

		expect(createImageBitmapMock).toHaveBeenCalledWith(originalBlob, {
			imageOrientation: 'from-image'
		});
		expect(result.wasCropped).toBe(false);
		expect(result.input.blob).toBe(originalBlob);
		expect(result.input.width).toBe(960);
		expect(result.input.height).toBe(540);
		expect(close).toHaveBeenCalledOnce();
	});

	it('bypasses createImageBitmap completely when knownDimensions fit maxEdge with no crop and supported MIME type', async () => {
		const createImageBitmapMock = vi.fn();
		vi.stubGlobal('createImageBitmap', createImageBitmapMock);

		for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
			const originalBlob = new Blob(['img-bytes'], { type });
			const result = await cropAndResizeForOcr(originalBlob, null, 1600, {
				width: 1200,
				height: 800
			});

			expect(createImageBitmapMock).not.toHaveBeenCalled();
			expect(result.wasCropped).toBe(false);
			expect(result.input.blob).toBe(originalBlob);
			expect(result.input.width).toBe(1200);
			expect(result.input.height).toBe(800);
		}
	});

	it('decodes once when knownDimensions exceed maxEdge or crop is active', async () => {
		const close = vi.fn();
		const createImageBitmapMock = vi.fn().mockResolvedValue({
			width: 4000,
			height: 3000,
			close
		});
		const encodedBlob = new Blob(['encoded-png'], { type: 'image/png' });
		const drawImage = vi.fn();
		class MockOffscreenCanvas {
			width: number;
			height: number;
			constructor(width: number, height: number) {
				this.width = width;
				this.height = height;
			}
			getContext() {
				return {
					imageSmoothingEnabled: true,
					imageSmoothingQuality: 'high',
					drawImage
				};
			}
			convertToBlob() {
				return Promise.resolve(encodedBlob);
			}
		}
		vi.stubGlobal('createImageBitmap', createImageBitmapMock);
		vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);

		const largeJpeg = new Blob(['12mp-jpeg'], { type: 'image/jpeg' });
		const resized = await cropAndResizeForOcr(largeJpeg, null, 1600, {
			width: 4000,
			height: 3000
		});

		expect(createImageBitmapMock).toHaveBeenCalledTimes(1);
		expect(resized.wasCropped).toBe(false);
		expect(resized.input.blob).toBe(encodedBlob);
		expect(resized.input.width).toBe(1600);
		expect(resized.input.height).toBe(1200);
		expect(close).toHaveBeenCalledTimes(1);
	});
});
