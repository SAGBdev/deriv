import { drawStroke, rectsIntersect } from './camera';
import type { ExportOptions, ExportedRegion, Rect, Stroke } from './types';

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

export interface ExportImageSource {
	rect: Rect;
	canvas: HTMLCanvasElement;
}

export async function exportRegionToPng(
	strokes: readonly Stroke[],
	worldRect: Rect,
	options: ExportOptions = {},
	images: readonly ExportImageSource[] = []
): Promise<ExportedRegion> {
	const padding = options.padding ?? 16;
	const baseScale = options.scale ?? 2;
	const background = options.background ?? '#ffffff';

	const intersectingImages = images.filter(
		(img) => img.rect.width > 0 && img.rect.height > 0 && rectsIntersect(img.rect, worldRect)
	);

	let scale = baseScale;
	for (const img of intersectingImages) {
		const nativeScale = Math.max(
			img.canvas.width / img.rect.width,
			img.canvas.height / img.rect.height
		);
		if (Number.isFinite(nativeScale) && nativeScale > scale) {
			scale = nativeScale;
		}
	}

	const rawSpanX = Math.max(1, worldRect.width + padding * 2);
	const rawSpanY = Math.max(1, worldRect.height + padding * 2);
	const maxScaleForEdge = MAX_EXPORT_EDGE / Math.max(rawSpanX, rawSpanY);
	if (scale > baseScale && scale > maxScaleForEdge) {
		scale = Math.max(baseScale, maxScaleForEdge);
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

	if (intersectingImages.length > 0) {
		ctx.save();
		ctx.beginPath();
		ctx.rect(worldRect.x, worldRect.y, worldRect.width, worldRect.height);
		ctx.clip();
		for (const img of intersectingImages) {
			ctx.drawImage(img.canvas, img.rect.x, img.rect.y, img.rect.width, img.rect.height);
		}
		ctx.restore();
	}

	const normalizeForOcr = options.normalizeForOcr ?? true;
	const ocrWidth = normalizeForOcr ? computeOcrStrokeWidth(worldRect.height) : undefined;
	const ocrColor = normalizeForOcr ? '#000000' : undefined;

	for (const stroke of strokes) {
		if (rectsIntersect(stroke.bounds, worldRect)) {
			drawStroke(
				ctx,
				stroke,
				ocrColor,
				ocrWidth !== undefined ? { uniformWidth: ocrWidth } : undefined
			);
		}
	}

	const dataUrl = canvas.toDataURL('image/png');
	const commaIndex = dataUrl.indexOf(',');
	const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
	const blob = await canvasToBlob(canvas);

	return {
		blob,
		base64,
		dataUrl,
		width,
		height
	};
}

export async function decodeImageBlobToCanvas(sourceBlob: Blob): Promise<HTMLCanvasElement> {
	const objectUrl = URL.createObjectURL(sourceBlob);
	try {
		const image = await new Promise<HTMLImageElement>((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve(img);
			img.onerror = () => reject(new Error('Failed to decode screenshot image.'));
			img.src = objectUrl;
		});

		const width = Math.max(1, image.naturalWidth || image.width);
		const height = Math.max(1, image.naturalHeight || image.height);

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

export interface LoadedScreenshot {
	canvas: HTMLCanvasElement;
	region: ExportedRegion;
}

export async function loadImageBlobAsRegion(sourceBlob: Blob): Promise<LoadedScreenshot> {
	const canvas = await decodeImageBlobToCanvas(sourceBlob);
	const dataUrl = canvas.toDataURL('image/png');
	const commaIndex = dataUrl.indexOf(',');
	const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
	const blob = await canvasToBlob(canvas);

	return {
		canvas,
		region: {
			blob,
			base64,
			dataUrl,
			width: canvas.width,
			height: canvas.height
		}
	};
}
