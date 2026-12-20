export const FORMULANET_SIZE = 384;
export const UNIMERNET_MEAN = 0.7931;
export const UNIMERNET_STD = 0.1738;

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

export interface GrayImage {
	width: number;
	height: number;
	data: Uint8Array;
}

export function rgbaToGray(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
	const data = new Uint8Array(width * height);
	for (let i = 0; i < data.length; i++) {
		const offset = i * 4;
		data[i] = Math.round(
			0.299 * rgba[offset] + 0.587 * rgba[offset + 1] + 0.114 * rgba[offset + 2]
		);
	}
	return { width, height, data };
}

export function maybeInvertDarkBackground(image: GrayImage): GrayImage {
	const threshold = 200;
	let darkPixels = 0;
	let lightPixels = 0;

	for (let i = 0; i < image.data.length; i++) {
		if (image.data[i] < threshold) darkPixels++;
		else lightPixels++;
	}

	if (darkPixels < lightPixels) return image;

	const inverted = new Uint8Array(image.data.length);
	for (let i = 0; i < image.data.length; i++) {
		inverted[i] = 255 - image.data[i];
	}
	return { width: image.width, height: image.height, data: inverted };
}

export function cropContentMargin(image: GrayImage): GrayImage {
	const { width, height, data } = image;
	let minVal = 255;
	let maxVal = 0;

	for (let i = 0; i < data.length; i++) {
		if (data[i] < minVal) minVal = data[i];
		if (data[i] > maxVal) maxVal = data[i];
	}

	if (maxVal === minVal) return image;

	const threshold = 200;
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	const range = maxVal - minVal;

	for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		for (let x = 0; x < width; x++) {
			const normalized = ((data[rowOffset + x] - minVal) / range) * 255;
			if (normalized < threshold) {
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}

	if (maxX < minX || maxY < minY) return image;

	const cropW = maxX - minX + 1;
	const cropH = maxY - minY + 1;
	const cropped = new Uint8Array(cropW * cropH);

	for (let y = 0; y < cropH; y++) {
		const srcStart = (minY + y) * width + minX;
		cropped.set(data.subarray(srcStart, srcStart + cropW), y * cropW);
	}

	return { width: cropW, height: cropH, data: cropped };
}

export function resizeAndPadGray(image: GrayImage, targetSize = FORMULANET_SIZE): GrayImage {
	const scale = Math.min(targetSize / image.width, targetSize / image.height);
	const newW = Math.max(1, Math.min(targetSize, Math.round(image.width * scale)));
	const newH = Math.max(1, Math.min(targetSize, Math.round(image.height * scale)));

	const padX = Math.floor((targetSize - newW) / 2);
	const padY = Math.floor((targetSize - newH) / 2);

	const out = new Uint8Array(targetSize * targetSize);
	const xRatio = image.width / newW;
	const yRatio = image.height / newH;

	for (let y = 0; y < newH; y++) {
		const srcY = Math.min(image.height - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
		const y0 = Math.floor(srcY);
		const y1 = Math.min(image.height - 1, y0 + 1);
		const wy = srcY - y0;

		for (let x = 0; x < newW; x++) {
			const srcX = Math.min(image.width - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
			const x0 = Math.floor(srcX);
			const x1 = Math.min(image.width - 1, x0 + 1);
			const wx = srcX - x0;

			const v00 = image.data[y0 * image.width + x0];
			const v10 = image.data[y0 * image.width + x1];
			const v01 = image.data[y1 * image.width + x0];
			const v11 = image.data[y1 * image.width + x1];

			const top = v00 + (v10 - v00) * wx;
			const bottom = v01 + (v11 - v01) * wx;
			out[(y + padY) * targetSize + (x + padX)] = Math.round(top + (bottom - top) * wy);
		}
	}

	return { width: targetSize, height: targetSize, data: out };
}

export function normalizeGray(
	image: GrayImage,
	mean = UNIMERNET_MEAN,
	std = UNIMERNET_STD
): Float32Array {
	const result = new Float32Array(image.data.length);
	for (let i = 0; i < image.data.length; i++) {
		result[i] = (image.data[i] / 255 - mean) / std;
	}
	return result;
}

export function preprocessRgbaForFormulaNet(
	rgba: Uint8ClampedArray,
	width: number,
	height: number
): Float32Array {
	let gray = rgbaToGray(rgba, width, height);
	gray = maybeInvertDarkBackground(gray);
	gray = cropContentMargin(gray);
	gray = resizeAndPadGray(gray, FORMULANET_SIZE);
	return normalizeGray(gray);
}

export async function preprocessBlobForFormulaNet(blob: Blob): Promise<Float32Array> {
	const bitmap = await createImageBitmap(blob);
	try {
		const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
		const ctx = canvas.getContext('2d');
		if (!ctx) {
			throw new Error('Could not acquire 2D context on OffscreenCanvas.');
		}

		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(bitmap, 0, 0);

		const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
		return preprocessRgbaForFormulaNet(imageData.data, canvas.width, canvas.height);
	} finally {
		bitmap.close();
	}
}
