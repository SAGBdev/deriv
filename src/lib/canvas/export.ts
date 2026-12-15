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

export async function exportRegionToPng(
	strokes: readonly Stroke[],
	worldRect: Rect,
	options: ExportOptions = {}
): Promise<ExportedRegion> {
	const padding = options.padding ?? 16;
	const scale = options.scale ?? 2;
	const background = options.background ?? '#ffffff';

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

	for (const stroke of strokes) {
		if (rectsIntersect(stroke.bounds, worldRect)) {
			drawStroke(ctx, stroke);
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

export interface LoadedScreenshot {
	canvas: HTMLCanvasElement;
	region: ExportedRegion;
}

export async function loadImageBlobAsRegion(sourceBlob: Blob): Promise<LoadedScreenshot> {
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
				width,
				height
			}
		};
	} finally {
		URL.revokeObjectURL(objectUrl);
	}
}
