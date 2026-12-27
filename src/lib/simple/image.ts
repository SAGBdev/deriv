import { decodeImage, encodeSourceToBlob } from '#lib/media/codec.ts';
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

	const decoded = await decodeImage(blob);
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

		const outBlob = await encodeSourceToBlob(decoded.source, geom, {
			type: 'image/png',
			imageSmoothingEnabled: true,
			imageSmoothingQuality: 'high'
		});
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
