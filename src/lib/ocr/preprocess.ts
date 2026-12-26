export const FORMULANET_SIZE = 384;
export const TEXTELLER_SIZE = 448;
export const UNIMERNET_MEAN = 0.7931;
export const UNIMERNET_STD = 0.1738;

export interface GrayImage {
	width: number;
	height: number;
	data: Uint8Array;
}

const CONTENT_THRESHOLD = 200;

/**
 * Computes the exact exclusive integer cutoff matching
 * `((value - minVal) / range) * 255 < CONTENT_THRESHOLD` under IEEE-754 arithmetic.
 */
function computeNormalizedCutoff(minVal: number, maxVal: number): number {
	const range = maxVal - minVal;
	let cutoff = minVal;
	while (cutoff <= maxVal && ((cutoff - minVal) / range) * 255 < CONTENT_THRESHOLD) {
		cutoff += 1;
	}
	return cutoff;
}

function findContentBounds(
	data: Uint8Array,
	width: number,
	height: number,
	minVal: number,
	maxVal: number,
	invert: boolean
): { minX: number; minY: number; width: number; height: number } | null {
	if (maxVal === minVal) return null;

	const effMin = invert ? 255 - maxVal : minVal;
	const effMax = invert ? 255 - minVal : maxVal;
	const cutoff = computeNormalizedCutoff(effMin, effMax);
	const rawInvertCutoff = 255 - cutoff;

	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;

	for (let y = 0; y < height; y++) {
		const rowOffset = y * width;
		for (let x = 0; x < width; x++) {
			const val = data[rowOffset + x];
			const isForeground = invert ? val > rawInvertCutoff : val < cutoff;
			if (isForeground) {
				if (x < minX) minX = x;
				if (x > maxX) maxX = x;
				if (y < minY) minY = y;
				if (y > maxY) maxY = y;
			}
		}
	}

	if (maxX < minX || maxY < minY) return null;
	return { minX, minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function resizeAndPadGrayRegion(
	data: Uint8Array,
	srcStride: number,
	minX: number,
	minY: number,
	cropW: number,
	cropH: number,
	invert: boolean,
	targetSize: number,
	padValue = 0
): GrayImage {
	const scale = Math.min(targetSize / cropW, targetSize / cropH);
	const newW = Math.max(1, Math.min(targetSize, Math.round(cropW * scale)));
	const newH = Math.max(1, Math.min(targetSize, Math.round(cropH * scale)));

	const padX = Math.floor((targetSize - newW) / 2);
	const padY = Math.floor((targetSize - newH) / 2);

	const out = new Uint8Array(targetSize * targetSize);
	if (padValue !== 0) {
		out.fill(padValue);
	}
	const xRatio = cropW / newW;
	const yRatio = cropH / newH;

	const x0Arr = new Int32Array(newW);
	const x1Arr = new Int32Array(newW);
	const wxArr = new Float64Array(newW);
	const maxSrcX = cropW - 1;
	for (let x = 0; x < newW; x++) {
		const srcX = Math.min(maxSrcX, Math.max(0, (x + 0.5) * xRatio - 0.5));
		const x0 = Math.floor(srcX);
		x0Arr[x] = minX + x0;
		x1Arr[x] = minX + Math.min(maxSrcX, x0 + 1);
		wxArr[x] = srcX - x0;
	}

	const maxSrcY = cropH - 1;
	for (let y = 0; y < newH; y++) {
		const srcY = Math.min(maxSrcY, Math.max(0, (y + 0.5) * yRatio - 0.5));
		const y0 = Math.floor(srcY);
		const y1 = Math.min(maxSrcY, y0 + 1);
		const wy = srcY - y0;
		const row0Offset = (minY + y0) * srcStride;
		const row1Offset = (minY + y1) * srcStride;
		const outRowOffset = (y + padY) * targetSize + padX;

		for (let x = 0; x < newW; x++) {
			const sx0 = x0Arr[x];
			const sx1 = x1Arr[x];
			const wx = wxArr[x];

			let v00 = data[row0Offset + sx0];
			let v10 = data[row0Offset + sx1];
			let v01 = data[row1Offset + sx0];
			let v11 = data[row1Offset + sx1];
			if (invert) {
				v00 = 255 - v00;
				v10 = 255 - v10;
				v01 = 255 - v01;
				v11 = 255 - v11;
			}

			const top = v00 + (v10 - v00) * wx;
			const bottom = v01 + (v11 - v01) * wx;
			out[outRowOffset + x] = Math.round(top + (bottom - top) * wy);
		}
	}

	return { width: targetSize, height: targetSize, data: out };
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
	let darkPixels = 0;
	let lightPixels = 0;

	for (let i = 0; i < image.data.length; i++) {
		if (image.data[i] < CONTENT_THRESHOLD) darkPixels++;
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

	const bounds = findContentBounds(data, width, height, minVal, maxVal, false);
	if (!bounds) return image;

	const cropped = new Uint8Array(bounds.width * bounds.height);
	for (let y = 0; y < bounds.height; y++) {
		const srcStart = (bounds.minY + y) * width + bounds.minX;
		cropped.set(data.subarray(srcStart, srcStart + bounds.width), y * bounds.width);
	}

	return { width: bounds.width, height: bounds.height, data: cropped };
}

export function resizeAndPadGray(image: GrayImage, targetSize = FORMULANET_SIZE): GrayImage {
	return resizeAndPadGrayRegion(
		image.data,
		image.width,
		0,
		0,
		image.width,
		image.height,
		false,
		targetSize
	);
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

function preprocessRgbaToSquareGray(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	targetSize: number,
	padValue: number
): GrayImage {
	const pixelCount = width * height;
	const gray = new Uint8Array(pixelCount);
	let darkPixels = 0;
	let minVal = 255;
	let maxVal = 0;

	for (let i = 0; i < pixelCount; i++) {
		const offset = i * 4;
		const val = Math.round(
			0.299 * rgba[offset] + 0.587 * rgba[offset + 1] + 0.114 * rgba[offset + 2]
		);
		gray[i] = val;
		if (val < CONTENT_THRESHOLD) darkPixels += 1;
		if (val < minVal) minVal = val;
		if (val > maxVal) maxVal = val;
	}

	const invert = darkPixels >= pixelCount - darkPixels;
	const bounds = findContentBounds(gray, width, height, minVal, maxVal, invert);
	return bounds
		? resizeAndPadGrayRegion(
				gray,
				width,
				bounds.minX,
				bounds.minY,
				bounds.width,
				bounds.height,
				invert,
				targetSize,
				padValue
			)
		: resizeAndPadGrayRegion(gray, width, 0, 0, width, height, invert, targetSize, padValue);
}

export function preprocessRgbaForFormulaNet(
	rgba: Uint8ClampedArray,
	width: number,
	height: number
): Float32Array {
	return normalizeGray(preprocessRgbaToSquareGray(rgba, width, height, FORMULANET_SIZE, 0));
}

export function preprocessRgbaForTexTeller(
	rgba: Uint8ClampedArray,
	width: number,
	height: number
): GrayImage {
	return preprocessRgbaToSquareGray(rgba, width, height, TEXTELLER_SIZE, 255);
}

async function decodeBlobOnWhite(blob: Blob): Promise<ImageData> {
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

		return ctx.getImageData(0, 0, canvas.width, canvas.height);
	} finally {
		bitmap.close();
	}
}

export async function preprocessBlobForFormulaNet(blob: Blob): Promise<Float32Array> {
	const imageData = await decodeBlobOnWhite(blob);
	return preprocessRgbaForFormulaNet(imageData.data, imageData.width, imageData.height);
}

export async function preprocessBlobForTexTeller(blob: Blob): Promise<GrayImage> {
	const imageData = await decodeBlobOnWhite(blob);
	return preprocessRgbaForTexTeller(imageData.data, imageData.width, imageData.height);
}
