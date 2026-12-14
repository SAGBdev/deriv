import { drawStroke, rectsIntersect } from './camera';
import type { ExportOptions, ExportedRegion, Rect, Stroke } from './types';

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) {
				resolve(blob);
			} else {
				reject(new Error('Failed to encode cropped region as PNG blob.'));
			}
		}, 'image/png');
	});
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
