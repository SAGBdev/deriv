import type { OcrInput } from '#lib/ocr/types.ts';
import type { NormalizedRect } from './types.ts';

export const MAX_OCR_EDGE = 1600;
export const MIN_CROP_FRACTION = 0.02;

const SUPPORTED_PASSTHROUGH_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export interface ImageDimensions {
	width: number;
	height: number;
}

export function isSupportedPassthroughMimeType(mimeType: string): boolean {
	return SUPPORTED_PASSTHROUGH_MIME_TYPES.has(mimeType.trim().toLowerCase());
}

export interface CropGeometry {
	sx: number;
	sy: number;
	sw: number;
	sh: number;
	dw: number;
	dh: number;
	isFullImage: boolean;
	needsResize: boolean;
}

export function clamp01(value: number): number {
	if (!Number.isFinite(value)) return 0;
	return Math.min(1, Math.max(0, value));
}

export function clampNormalizedRect(rect: NormalizedRect): NormalizedRect {
	const x1 = clamp01(rect.x);
	const y1 = clamp01(rect.y);
	const x2 = clamp01(rect.x + rect.width);
	const y2 = clamp01(rect.y + rect.height);
	const left = Math.min(x1, x2);
	const top = Math.min(y1, y2);
	return {
		x: left,
		y: top,
		width: Math.max(0, Math.max(x1, x2) - left),
		height: Math.max(0, Math.max(y1, y2) - top)
	};
}

/**
 * Computes integer source crop coordinates and aspect-ratio-preserving output
 * dimensions downscaled so the longest edge is at most `maxEdge` pixels.
 */
export function computeCropGeometry(
	naturalWidth: number,
	naturalHeight: number,
	crop: NormalizedRect | null,
	maxEdge = MAX_OCR_EDGE
): CropGeometry {
	const safeW = Math.max(1, Math.round(naturalWidth));
	const safeH = Math.max(1, Math.round(naturalHeight));
	const safeMaxEdge = Math.max(1, Math.round(maxEdge));

	let sx = 0;
	let sy = 0;
	let sw = safeW;
	let sh = safeH;

	if (crop) {
		const clamped = clampNormalizedRect(crop);
		const rawLeft = Math.round(clamped.x * safeW);
		const rawTop = Math.round(clamped.y * safeH);
		const rawRight = Math.round((clamped.x + clamped.width) * safeW);
		const rawBottom = Math.round((clamped.y + clamped.height) * safeH);

		sx = Math.min(safeW - 1, Math.max(0, rawLeft));
		sy = Math.min(safeH - 1, Math.max(0, rawTop));
		sw = Math.max(1, Math.min(safeW - sx, rawRight - sx));
		sh = Math.max(1, Math.min(safeH - sy, rawBottom - sy));
	}

	const isFullImage = crop === null || (sx === 0 && sy === 0 && sw === safeW && sh === safeH);
	const longest = Math.max(sw, sh);
	const scale = longest > safeMaxEdge ? safeMaxEdge / longest : 1;
	const dw = Math.max(1, Math.round(sw * scale));
	const dh = Math.max(1, Math.round(sh * scale));
	const needsResize = dw < sw || dh < sh;

	return { sx, sy, sw, sh, dw, dh, isFullImage, needsResize };
}

async function decodeWithImageElement(
	blob: Blob
): Promise<{ source: HTMLImageElement; width: number; height: number; cleanup: () => void }> {
	const url = URL.createObjectURL(blob);
	try {
		const img = new Image();
		img.decoding = 'async';
		await new Promise<void>((resolve, reject) => {
			img.onload = () => resolve();
			img.onerror = () => reject(new Error('Failed to decode image'));
			img.src = url;
		});
		const width = img.naturalWidth || img.width;
		const height = img.naturalHeight || img.height;
		if (!width || !height) {
			throw new Error('Image has zero dimensions');
		}
		return {
			source: img,
			width,
			height,
			cleanup: () => URL.revokeObjectURL(url)
		};
	} catch (err) {
		URL.revokeObjectURL(url);
		throw err;
	}
}

async function decodeDrawable(
	blob: Blob
): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
	if (typeof createImageBitmap === 'function') {
		try {
			const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
			if (bitmap.width > 0 && bitmap.height > 0) {
				return {
					source: bitmap,
					width: bitmap.width,
					height: bitmap.height,
					cleanup: () => bitmap.close()
				};
			}
			bitmap.close();
		} catch {
			// Fall back to HTMLImageElement decoding (e.g., SVG or unsupported createImageBitmap option)
		}
	}
	return decodeWithImageElement(blob);
}

export async function decodeImageMetadata(blob: Blob): Promise<{ width: number; height: number }> {
	const decoded = await decodeDrawable(blob);
	try {
		return { width: decoded.width, height: decoded.height };
	} finally {
		decoded.cleanup();
	}
}

async function renderToPngBlob(source: CanvasImageSource, geom: CropGeometry): Promise<Blob> {
	if (typeof OffscreenCanvas !== 'undefined') {
		const canvas = new OffscreenCanvas(geom.dw, geom.dh);
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Could not acquire 2D canvas context');
		ctx.imageSmoothingEnabled = true;
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(source, geom.sx, geom.sy, geom.sw, geom.sh, 0, 0, geom.dw, geom.dh);
		return canvas.convertToBlob({ type: 'image/png' });
	}

	const canvas = document.createElement('canvas');
	canvas.width = geom.dw;
	canvas.height = geom.dh;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('Could not acquire 2D canvas context');
	ctx.imageSmoothingEnabled = true;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(source, geom.sx, geom.sy, geom.sw, geom.sh, 0, 0, geom.dw, geom.dh);

	const outBlob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob((result) => resolve(result), 'image/png')
	);
	if (!outBlob) {
		throw new Error('Failed to encode cropped image');
	}
	return outBlob;
}

/**
 * Prepares an image for OCR:
 * - Passes through the original blob untouched (without decoding or canvas
 *   re-encoding) when sending the full image, its dimensions are already known
 *   to be <= `maxEdge`, and its MIME type is directly supported by OCR providers.
 * - Otherwise decodes once, crops to `crop` and/or downscales proportionally
 *   to `maxEdge`, preserving EXIF orientation via `createImageBitmap`.
 */
export async function cropAndResizeForOcr(
	blob: Blob,
	crop: NormalizedRect | null,
	maxEdge = MAX_OCR_EDGE,
	knownDimensions?: ImageDimensions
): Promise<{ input: OcrInput; wasCropped: boolean }> {
	const canPassthrough = isSupportedPassthroughMimeType(blob.type);

	if (
		knownDimensions &&
		knownDimensions.width > 0 &&
		knownDimensions.height > 0 &&
		canPassthrough
	) {
		const geom = computeCropGeometry(knownDimensions.width, knownDimensions.height, crop, maxEdge);
		if (geom.isFullImage && !geom.needsResize) {
			return {
				input: {
					blob,
					width: geom.dw,
					height: geom.dh
				},
				wasCropped: false
			};
		}
	}

	const decoded = await decodeDrawable(blob);
	try {
		const geom = computeCropGeometry(decoded.width, decoded.height, crop, maxEdge);
		if (geom.isFullImage && !geom.needsResize && canPassthrough) {
			return {
				input: {
					blob,
					width: geom.dw,
					height: geom.dh
				},
				wasCropped: false
			};
		}

		const outBlob = await renderToPngBlob(decoded.source, geom);
		return {
			input: {
				blob: outBlob,
				width: geom.dw,
				height: geom.dh
			},
			wasCropped: !geom.isFullImage
		};
	} finally {
		decoded.cleanup();
	}
}
