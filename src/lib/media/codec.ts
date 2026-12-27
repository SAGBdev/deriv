export interface DecodedImage {
	source: ImageBitmap | HTMLImageElement;
	width: number;
	height: number;
	cleanup: () => void;
}

export interface DrawRegion {
	sx: number;
	sy: number;
	sw: number;
	sh: number;
	dw: number;
	dh: number;
}

export interface EncodeCanvasOptions {
	type?: string;
	quality?: number;
	imageSmoothingEnabled?: boolean;
	imageSmoothingQuality?: ImageSmoothingQuality;
}

export function isImageBitmap(source: unknown): source is ImageBitmap {
	return (
		typeof source === 'object' &&
		source !== null &&
		'close' in source &&
		typeof (source as { close?: unknown }).close === 'function'
	);
}

async function decodeImageViaElement(blob: Blob): Promise<DecodedImage> {
	const url = URL.createObjectURL(blob);
	let transferred = false;
	try {
		const img = new Image();
		img.decoding = 'async';
		await new Promise<void>((resolve, reject) => {
			img.onload = () => resolve();
			img.onerror = () => reject(new Error('Failed to decode screenshot image.'));
			img.src = url;
		});
		const width = img.naturalWidth || img.width;
		const height = img.naturalHeight || img.height;
		if (width <= 0 || height <= 0) {
			throw new Error('Decoded screenshot image has invalid dimensions.');
		}
		transferred = true;
		return {
			source: img,
			width,
			height,
			cleanup: () => URL.revokeObjectURL(url)
		};
	} finally {
		if (!transferred) {
			URL.revokeObjectURL(url);
		}
	}
}

export async function decodeImage(blob: Blob): Promise<DecodedImage> {
	if (typeof createImageBitmap === 'function') {
		let bitmap: ImageBitmap | null = null;
		try {
			bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
			if (bitmap.width > 0 && bitmap.height > 0) {
				const validBitmap = bitmap;
				bitmap = null;
				return {
					source: validBitmap,
					width: validBitmap.width,
					height: validBitmap.height,
					cleanup: () => validBitmap.close()
				};
			}
		} catch {
			// Fall back to HTMLImageElement decoding (e.g. SVG or unsupported createImageBitmap option)
		} finally {
			bitmap?.close();
		}
	}
	return decodeImageViaElement(blob);
}

function hasConvertToBlob(canvas: HTMLCanvasElement | OffscreenCanvas): canvas is OffscreenCanvas {
	return 'convertToBlob' in canvas && typeof canvas.convertToBlob === 'function';
}

export function canvasToBlob(
	canvas: HTMLCanvasElement | OffscreenCanvas,
	type = 'image/png',
	quality?: number
): Promise<Blob> {
	if (hasConvertToBlob(canvas)) {
		return canvas.convertToBlob(quality !== undefined ? { type, quality } : { type });
	}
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

function createRenderCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
	if (typeof OffscreenCanvas !== 'undefined') {
		return new OffscreenCanvas(width, height);
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas;
}

function getCanvas2dContext(
	canvas: HTMLCanvasElement | OffscreenCanvas
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
	return hasConvertToBlob(canvas) ? canvas.getContext('2d') : canvas.getContext('2d');
}

export async function encodeSourceToBlob(
	source: CanvasImageSource,
	region: DrawRegion,
	options: EncodeCanvasOptions = {}
): Promise<Blob> {
	const {
		type = 'image/png',
		quality,
		imageSmoothingEnabled = true,
		imageSmoothingQuality = 'high'
	} = options;
	const canvas = createRenderCanvas(region.dw, region.dh);
	const ctx = getCanvas2dContext(canvas);
	if (!ctx) {
		throw new Error('Could not acquire 2D canvas context');
	}
	ctx.imageSmoothingEnabled = imageSmoothingEnabled;
	if (imageSmoothingEnabled) {
		ctx.imageSmoothingQuality = imageSmoothingQuality;
	}
	ctx.drawImage(source, region.sx, region.sy, region.sw, region.sh, 0, 0, region.dw, region.dh);
	return canvasToBlob(canvas, type, quality);
}
