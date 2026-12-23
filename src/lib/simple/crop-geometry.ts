import { clamp01, MIN_CROP_FRACTION } from './image.ts';
import type { NormalizedRect } from './types.ts';

export type CornerMode = 'nw' | 'ne' | 'sw' | 'se';
export type CropEdgeField = 'x' | 'y' | 'width' | 'height';

/**
 * Builds a clamped normalized rectangle from drag start and end points,
 * normalizing inverted drags so width and height are never negative.
 */
export function drawCropRect(
	startX: number,
	startY: number,
	endX: number,
	endY: number
): NormalizedRect {
	const x1 = clamp01(startX);
	const y1 = clamp01(startY);
	const x2 = clamp01(endX);
	const y2 = clamp01(endY);
	return {
		x: Math.min(x1, x2),
		y: Math.min(y1, y2),
		width: Math.abs(x2 - x1),
		height: Math.abs(y2 - y1)
	};
}

/**
 * Translates a crop rectangle by `(dx, dy)` while keeping it inside `[0, 1]`.
 */
export function moveCropRect(rect: NormalizedRect, dx: number, dy: number): NormalizedRect {
	const safeDx = Number.isFinite(dx) ? dx : 0;
	const safeDy = Number.isFinite(dy) ? dy : 0;
	return {
		x: Math.min(1 - rect.width, Math.max(0, rect.x + safeDx)),
		y: Math.min(1 - rect.height, Math.max(0, rect.y + safeDy)),
		width: rect.width,
		height: rect.height
	};
}

/**
 * Resizes the specified corner of `rect` toward `(targetX, targetY)`,
 * clamping to `[0, 1]` and enforcing `MIN_CROP_FRACTION`.
 */
export function resizeCropCorner(
	rect: NormalizedRect,
	corner: CornerMode,
	targetX: number,
	targetY: number
): NormalizedRect {
	let x1 = rect.x;
	let y1 = rect.y;
	let x2 = rect.x + rect.width;
	let y2 = rect.y + rect.height;

	if (corner === 'nw' || corner === 'sw') {
		const nextX = Number.isFinite(targetX) ? targetX : x1;
		x1 = clamp01(Math.min(nextX, x2 - MIN_CROP_FRACTION));
	} else {
		const nextX = Number.isFinite(targetX) ? targetX : x2;
		x2 = clamp01(Math.max(nextX, x1 + MIN_CROP_FRACTION));
	}

	if (corner === 'nw' || corner === 'ne') {
		const nextY = Number.isFinite(targetY) ? targetY : y1;
		y1 = clamp01(Math.min(nextY, y2 - MIN_CROP_FRACTION));
	} else {
		const nextY = Number.isFinite(targetY) ? targetY : y2;
		y2 = clamp01(Math.max(nextY, y1 + MIN_CROP_FRACTION));
	}

	return {
		x: x1,
		y: y1,
		width: Math.max(MIN_CROP_FRACTION, x2 - x1),
		height: Math.max(MIN_CROP_FRACTION, y2 - y1)
	};
}

/**
 * Updates one edge or size field from a percentage in `[0, 100]`,
 * clamping to `[0, 1]` and enforcing `MIN_CROP_FRACTION`.
 * Returns `rect` unchanged when `percent` is non-finite.
 */
export function setCropEdgePercent(
	rect: NormalizedRect,
	field: CropEdgeField,
	percent: number
): NormalizedRect {
	if (!Number.isFinite(percent)) return rect;
	const fraction = clamp01(percent / 100);

	let { x, y, width, height } = rect;
	if (field === 'x') {
		x = Math.min(1 - MIN_CROP_FRACTION, fraction);
		width = Math.max(MIN_CROP_FRACTION, Math.min(width, 1 - x));
	} else if (field === 'y') {
		y = Math.min(1 - MIN_CROP_FRACTION, fraction);
		height = Math.max(MIN_CROP_FRACTION, Math.min(height, 1 - y));
	} else if (field === 'width') {
		width = Math.max(MIN_CROP_FRACTION, Math.min(1 - x, fraction));
	} else {
		height = Math.max(MIN_CROP_FRACTION, Math.min(1 - y, fraction));
	}

	return { x, y, width, height };
}

/**
 * Builds the `evenodd` SVG path string for the `0-100` viewBox crop scrim overlay.
 */
export function buildCropScrimPath(rect: NormalizedRect | null): string {
	if (!rect) return '';
	const x1 = rect.x * 100;
	const y1 = rect.y * 100;
	const x2 = (rect.x + rect.width) * 100;
	const y2 = (rect.y + rect.height) * 100;
	return `M0 0 H100 V100 H0 Z M${x1} ${y1} H${x2} V${y2} H${x1} Z`;
}
