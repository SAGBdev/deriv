import { rectsIntersect } from './geometry';
import { drawStroke } from './stroke-renderer';
import type { ExportOptions, ExportedRegion, Rect, Stroke } from './types';

/**
 * Computes a normalized OCR stroke width (in world units) proportional to the
 * captured region's height so thin S strokes don't break up and thick L strokes
 * don't bleed together in vision/OCR models.
 */
export function computeOcrStrokeWidth(worldRectHeight: number, fallbackWidth = 3.5): number {
	if (!Number.isFinite(worldRectHeight) || worldRectHeight <= 0) {
		return fallbackWidth;
	}
	return Math.min(6, Math.max(2, worldRectHeight * 0.035));
}

function canvasToBlob(
	canvas: HTMLCanvasElement,
	type = 'image/png',
	quality?: number
): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => {
				if (blob) {
					resolve(blob);
				} else {
					reject(new Error(`Failed to encode canvas as ${type} blob.`));
				}
			},
			type,
			quality
		);
	});
}

export interface CompressOptions {
	maxEdge?: number;
	quality?: number;
}

export async function compressCanvasForStorage(
	source: HTMLCanvasElement,
	options: CompressOptions = {}
): Promise<Blob> {
	const maxEdge = options.maxEdge ?? 1400;
	const quality = options.quality ?? 0.82;

	const longest = Math.max(source.width, source.height);
	const scale = longest > maxEdge ? maxEdge / longest : 1;
	const width = Math.max(1, Math.round(source.width * scale));
	const height = Math.max(1, Math.round(source.height * scale));

	let target = source;
	if (scale < 1) {
		const resized = document.createElement('canvas');
		resized.width = width;
		resized.height = height;
		const ctx = resized.getContext('2d');
		if (ctx) {
			ctx.drawImage(source, 0, 0, width, height);
			target = resized;
		}
	}

	try {
		const webp = await canvasToBlob(target, 'image/webp', quality);
		if (webp.type === 'image/webp') {
			return webp;
		}
	} catch {
		// Fall back to JPEG below
	}

	const jpegCanvas = document.createElement('canvas');
	jpegCanvas.width = target.width;
	jpegCanvas.height = target.height;
	const jpegCtx = jpegCanvas.getContext('2d');
	if (jpegCtx) {
		jpegCtx.fillStyle = '#ffffff';
		jpegCtx.fillRect(0, 0, jpegCanvas.width, jpegCanvas.height);
		jpegCtx.drawImage(target, 0, 0);
		try {
			return await canvasToBlob(jpegCanvas, 'image/jpeg', quality);
		} catch {
			// Fall back to PNG below
		}
	}

	return canvasToBlob(target, 'image/png');
}

const MAX_EXPORT_EDGE = 2048;

export type DecodedImageSurface = ImageBitmap | HTMLCanvasElement;

export function isImageSurfaceReady(
	surface: DecodedImageSurface | undefined
): surface is DecodedImageSurface {
	return surface !== undefined && surface.width !== 0 && surface.height !== 0;
}

function isImageBitmapSurface(surface: DecodedImageSurface): surface is ImageBitmap {
	return 'close' in surface && typeof surface.close === 'function';
}

export function closeImageSurfaceIfBitmap(surface: DecodedImageSurface | undefined): void {
	if (surface && isImageBitmapSurface(surface)) {
		surface.close();
	}
}

export interface ExportImageSource {
	id?: string;
	rect: Rect;
	canvas?: DecodedImageSurface;
}

export async function exportRegionToPng(
	strokes: readonly Stroke[],
	worldRect: Rect,
	options: ExportOptions = {},
	images: readonly ExportImageSource[] = [],
	getImageBlob?: (id: string) => Blob | undefined
): Promise<ExportedRegion> {
	const padding = options.padding ?? 16;
	const baseScale = options.scale ?? 2;
	const background = options.background ?? '#ffffff';

	const intersectingImages = images.filter(
		(img) => img.rect.width > 0 && img.rect.height > 0 && rectsIntersect(img.rect, worldRect)
	);

	const temporarySurfaces: DecodedImageSurface[] = [];
	const resolvedImages: { rect: Rect; surface: DecodedImageSurface }[] = [];

	try {
		const decodedResults = await Promise.all(
			intersectingImages.map(async (img) => {
				if (isImageSurfaceReady(img.canvas)) {
					return { rect: img.rect, surface: img.canvas, temporary: false };
				}
				const blob = img.id !== undefined ? getImageBlob?.(img.id) : undefined;
				if (!blob) {
					return null;
				}
				try {
					const surface = await decodeImageBlob(blob);
					return { rect: img.rect, surface, temporary: true };
				} catch {
					return null;
				}
			})
		);

		for (const item of decodedResults) {
			if (!item) continue;
			if (item.temporary) {
				temporarySurfaces.push(item.surface);
			}
			resolvedImages.push({ rect: item.rect, surface: item.surface });
		}

		let scale = baseScale;
		for (const img of resolvedImages) {
			const nativeScale = Math.max(
				img.surface.width / img.rect.width,
				img.surface.height / img.rect.height
			);
			if (Number.isFinite(nativeScale) && nativeScale > scale) {
				scale = nativeScale;
			}
		}

		const rawSpanX = Math.max(1, worldRect.width + padding * 2);
		const rawSpanY = Math.max(1, worldRect.height + padding * 2);
		const maxScaleForEdge = MAX_EXPORT_EDGE / Math.max(rawSpanX, rawSpanY);
		if (scale > maxScaleForEdge) {
			scale = Math.max(0.01, maxScaleForEdge);
		}

		const width = Math.max(1, Math.ceil((worldRect.width + padding * 2) * scale));
		const height = Math.max(1, Math.ceil((worldRect.height + padding * 2) * scale));

		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;

		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('Could not acquire 2D canvas context for PNG export.');
		}

		ctx.fillStyle = background;
		ctx.fillRect(0, 0, width, height);

		ctx.setTransform(
			scale,
			0,
			0,
			scale,
			(-worldRect.x + padding) * scale,
			(-worldRect.y + padding) * scale
		);

		if (resolvedImages.length > 0) {
			ctx.save();
			ctx.beginPath();
			ctx.rect(worldRect.x, worldRect.y, worldRect.width, worldRect.height);
			ctx.clip();
			for (const img of resolvedImages) {
				ctx.drawImage(img.surface, img.rect.x, img.rect.y, img.rect.width, img.rect.height);
			}
			ctx.restore();
		}

		const { strokeColorOverride, strokeWidthOverride } = options;

		for (const stroke of strokes) {
			if (rectsIntersect(stroke.bounds, worldRect)) {
				drawStroke(
					ctx,
					stroke,
					strokeColorOverride,
					strokeWidthOverride !== undefined ? { uniformWidth: strokeWidthOverride } : undefined
				);
			}
		}

		const blob = await canvasToBlob(canvas, 'image/png');

		return {
			blob,
			width,
			height
		};
	} finally {
		for (const surface of temporarySurfaces) {
			closeImageSurfaceIfBitmap(surface);
		}
	}
}

async function decodeImageBlobViaElement(sourceBlob: Blob): Promise<HTMLCanvasElement> {
	const objectUrl = URL.createObjectURL(sourceBlob);
	try {
		const image = await new Promise<HTMLImageElement>((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = () => reject(new Error('Failed to decode screenshot image.'));
			img.src = objectUrl;
		});

		const width = image.naturalWidth || image.width;
		const height = image.naturalHeight || image.height;
		if (width <= 0 || height <= 0) {
			throw new Error('Decoded screenshot image has invalid dimensions.');
		}

		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;

		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('Could not acquire 2D canvas context for screenshot import.');
		}

		ctx.drawImage(image, 0, 0, width, height);
		return canvas;
	} finally {
		URL.revokeObjectURL(objectUrl);
	}
}

export async function decodeImageBlob(sourceBlob: Blob): Promise<DecodedImageSurface> {
	if (typeof createImageBitmap === 'function') {
		try {
			const bitmap = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' });
			if (bitmap.width > 0 && bitmap.height > 0) {
				return bitmap;
			}
			bitmap.close();
		} catch {
			// Fall back to HTMLCanvasElement decoding (e.g. SVG or unsupported createImageBitmap option)
		}
	}
	return decodeImageBlobViaElement(sourceBlob);
}

export async function decodeImageBlobToCanvas(sourceBlob: Blob): Promise<HTMLCanvasElement> {
	const surface = await decodeImageBlob(sourceBlob);
	if (!isImageBitmapSurface(surface)) {
		return surface;
	}
	try {
		const canvas = document.createElement('canvas');
		canvas.width = surface.width;
		canvas.height = surface.height;

		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('Could not acquire 2D canvas context for screenshot import.');
		}

		ctx.drawImage(surface, 0, 0, surface.width, surface.height);
		return canvas;
	} finally {
		closeImageSurfaceIfBitmap(surface);
	}
}
