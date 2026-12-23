import { describe, expect, it } from 'vitest';
import {
	buildCropScrimPath,
	drawCropRect,
	moveCropRect,
	resizeCropCorner,
	setCropEdgePercent
} from './crop-geometry.ts';
import { MIN_CROP_FRACTION } from './image.ts';
import type { NormalizedRect } from './types.ts';

const BASE_RECT: NormalizedRect = { x: 0.1, y: 0.2, width: 0.5, height: 0.4 };

describe('drawCropRect', () => {
	it('normalizes inverted drags so width and height stay non-negative', () => {
		const rect = drawCropRect(0.8, 0.7, 0.2, 0.3);
		expect(rect.x).toBeCloseTo(0.2);
		expect(rect.y).toBeCloseTo(0.3);
		expect(rect.width).toBeCloseTo(0.6);
		expect(rect.height).toBeCloseTo(0.4);
	});

	it('clamps out-of-bounds and non-finite coordinates to [0, 1]', () => {
		expect(drawCropRect(-0.2, 0.25, 1.4, 0.75)).toEqual({
			x: 0,
			y: 0.25,
			width: 1,
			height: 0.5
		});
		expect(drawCropRect(Number.NaN, 0.1, 0.5, Number.POSITIVE_INFINITY)).toEqual({
			x: 0,
			y: 0,
			width: 0.5,
			height: 0.1
		});
	});
});

describe('moveCropRect', () => {
	it('translates a rect within [0, 1] and clamps at all four boundaries', () => {
		const moved = moveCropRect(BASE_RECT, 0.15, -0.05);
		expect(moved.x).toBeCloseTo(0.25);
		expect(moved.y).toBeCloseTo(0.15);
		expect(moved.width).toBe(BASE_RECT.width);
		expect(moved.height).toBe(BASE_RECT.height);

		expect(moveCropRect(BASE_RECT, -1, -1)).toEqual({
			x: 0,
			y: 0,
			width: 0.5,
			height: 0.4
		});
		expect(moveCropRect(BASE_RECT, 1, 1)).toEqual({
			x: 0.5,
			y: 0.6,
			width: 0.5,
			height: 0.4
		});
	});

	it('ignores non-finite deltas', () => {
		expect(moveCropRect(BASE_RECT, Number.NaN, Number.POSITIVE_INFINITY)).toEqual(BASE_RECT);
	});
});

describe('resizeCropCorner', () => {
	it('resizes all four corners toward target points within [0, 1]', () => {
		const nw = resizeCropCorner(BASE_RECT, 'nw', 0.05, 0.1);
		expect(nw.x).toBeCloseTo(0.05);
		expect(nw.y).toBeCloseTo(0.1);
		expect(nw.width).toBeCloseTo(0.55);
		expect(nw.height).toBeCloseTo(0.5);

		const ne = resizeCropCorner(BASE_RECT, 'ne', 0.9, 0.15);
		expect(ne.x).toBeCloseTo(0.1);
		expect(ne.y).toBeCloseTo(0.15);
		expect(ne.width).toBeCloseTo(0.8);
		expect(ne.height).toBeCloseTo(0.45);

		const sw = resizeCropCorner(BASE_RECT, 'sw', -0.1, 0.95);
		expect(sw.x).toBeCloseTo(0);
		expect(sw.y).toBeCloseTo(0.2);
		expect(sw.width).toBeCloseTo(0.6);
		expect(sw.height).toBeCloseTo(0.75);

		const se = resizeCropCorner(BASE_RECT, 'se', 1.2, 1.3);
		expect(se.x).toBeCloseTo(0.1);
		expect(se.y).toBeCloseTo(0.2);
		expect(se.width).toBeCloseTo(0.9);
		expect(se.height).toBeCloseTo(0.8);
	});

	it('enforces MIN_CROP_FRACTION when dragging past the opposite edge on every corner', () => {
		const nw = resizeCropCorner(BASE_RECT, 'nw', 0.9, 0.9);
		expect(nw.x).toBeCloseTo(0.6 - MIN_CROP_FRACTION);
		expect(nw.y).toBeCloseTo(0.6 - MIN_CROP_FRACTION);
		expect(nw.width).toBeCloseTo(MIN_CROP_FRACTION);
		expect(nw.height).toBeCloseTo(MIN_CROP_FRACTION);

		const ne = resizeCropCorner(BASE_RECT, 'ne', 0, 0.9);
		expect(ne.x).toBeCloseTo(0.1);
		expect(ne.y).toBeCloseTo(0.6 - MIN_CROP_FRACTION);
		expect(ne.width).toBeCloseTo(MIN_CROP_FRACTION);
		expect(ne.height).toBeCloseTo(MIN_CROP_FRACTION);

		const sw = resizeCropCorner(BASE_RECT, 'sw', 0.9, 0);
		expect(sw.x).toBeCloseTo(0.6 - MIN_CROP_FRACTION);
		expect(sw.y).toBeCloseTo(0.2);
		expect(sw.width).toBeCloseTo(MIN_CROP_FRACTION);
		expect(sw.height).toBeCloseTo(MIN_CROP_FRACTION);

		const se = resizeCropCorner(BASE_RECT, 'se', 0, 0);
		expect(se.x).toBeCloseTo(0.1);
		expect(se.y).toBeCloseTo(0.2);
		expect(se.width).toBeCloseTo(MIN_CROP_FRACTION);
		expect(se.height).toBeCloseTo(MIN_CROP_FRACTION);
	});

	it('keeps the current edge when given non-finite coordinates', () => {
		const resized = resizeCropCorner(BASE_RECT, 'nw', Number.NaN, Number.POSITIVE_INFINITY);
		expect(resized.x).toBeCloseTo(BASE_RECT.x);
		expect(resized.y).toBeCloseTo(BASE_RECT.y);
		expect(resized.width).toBeCloseTo(BASE_RECT.width);
		expect(resized.height).toBeCloseTo(BASE_RECT.height);
	});
});

describe('setCropEdgePercent', () => {
	it('returns the exact same rect reference for NaN and Infinity', () => {
		expect(setCropEdgePercent(BASE_RECT, 'x', Number.NaN)).toBe(BASE_RECT);
		expect(setCropEdgePercent(BASE_RECT, 'y', Number.POSITIVE_INFINITY)).toBe(BASE_RECT);
		expect(setCropEdgePercent(BASE_RECT, 'width', Number.NEGATIVE_INFINITY)).toBe(BASE_RECT);
	});

	it('clamps x, y, width, and height percentages while preserving MIN_CROP_FRACTION', () => {
		const shiftedX = setCropEdgePercent(BASE_RECT, 'x', 80);
		expect(shiftedX.x).toBeCloseTo(0.8);
		expect(shiftedX.width).toBeCloseTo(0.2);

		const clampedX = setCropEdgePercent(BASE_RECT, 'x', 120);
		expect(clampedX.x).toBeCloseTo(1 - MIN_CROP_FRACTION);
		expect(clampedX.width).toBeCloseTo(MIN_CROP_FRACTION);

		const clampedY = setCropEdgePercent(BASE_RECT, 'y', 99);
		expect(clampedY.y).toBeCloseTo(1 - MIN_CROP_FRACTION);
		expect(clampedY.height).toBeCloseTo(MIN_CROP_FRACTION);

		const clampedWidth = setCropEdgePercent(BASE_RECT, 'width', 0);
		expect(clampedWidth.width).toBeCloseTo(MIN_CROP_FRACTION);

		const maxWidth = setCropEdgePercent(BASE_RECT, 'width', 150);
		expect(maxWidth.width).toBeCloseTo(0.9);

		const maxHeight = setCropEdgePercent(BASE_RECT, 'height', 150);
		expect(maxHeight.height).toBeCloseTo(0.8);
	});
});

describe('buildCropScrimPath', () => {
	it('returns an empty string when crop is null', () => {
		expect(buildCropScrimPath(null)).toBe('');
	});

	it('builds the expected 0-100 SVG evenodd scrim path', () => {
		expect(buildCropScrimPath({ x: 0.1, y: 0.25, width: 0.5, height: 0.4 })).toBe(
			'M0 0 H100 V100 H0 Z M10 25 H60 V65 H10 Z'
		);
	});
});
