import { describe, expect, it } from 'vitest';
import {
	computeBounds,
	distToSegmentSquared,
	normalizeRect,
	placeTiledRect,
	pointNearStroke,
	rectsIntersect,
	shrinkRectToStrokes
} from './geometry';

describe('normalizeRect', () => {
	it('normalizes drags in all four directions', () => {
		expect(normalizeRect(10, 20, 50, 80)).toEqual({ x: 10, y: 20, width: 40, height: 60 });
		expect(normalizeRect(50, 80, 10, 20)).toEqual({ x: 10, y: 20, width: 40, height: 60 });
		expect(normalizeRect(50, 20, 10, 80)).toEqual({ x: 10, y: 20, width: 40, height: 60 });
		expect(normalizeRect(10, 80, 50, 20)).toEqual({ x: 10, y: 20, width: 40, height: 60 });
	});
});

describe('computeBounds', () => {
	it('returns empty rect for no points', () => {
		expect(computeBounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
	});

	it('computes AABB with optional padding', () => {
		const bounds = computeBounds(
			[
				{ x: 10, y: -5, pressure: 0.5 },
				{ x: 30, y: 15, pressure: 0.8 },
				{ x: 20, y: 5, pressure: 0.3 }
			],
			2
		);
		expect(bounds).toEqual({ x: 8, y: -7, width: 24, height: 24 });
	});
});

describe('rectsIntersect', () => {
	it('detects overlapping, edge-touching, and disjoint rects', () => {
		const base = { x: 0, y: 0, width: 100, height: 100 };
		expect(rectsIntersect(base, { x: 50, y: 50, width: 100, height: 100 })).toBe(true);
		expect(rectsIntersect(base, { x: 100, y: 0, width: 20, height: 20 })).toBe(true);
		expect(rectsIntersect(base, { x: 101, y: 0, width: 20, height: 20 })).toBe(false);
		expect(rectsIntersect(base, { x: 0, y: -21, width: 20, height: 20 })).toBe(false);
	});
});

describe('distToSegmentSquared', () => {
	it('computes exact squared distance to interior and clamped endpoints', () => {
		expect(distToSegmentSquared(5, 3, 0, 0, 10, 0)).toBeCloseTo(9, 6);
		expect(distToSegmentSquared(-3, 4, 0, 0, 10, 0)).toBeCloseTo(25, 6);
		expect(distToSegmentSquared(13, 4, 0, 0, 10, 0)).toBeCloseTo(25, 6);
	});

	it('falls back to start-point distance for zero-length and near-zero segments', () => {
		expect(distToSegmentSquared(3, 4, 0, 0, 0, 0)).toBeCloseTo(25, 6);
		expect(distToSegmentSquared(3, 4, 0, 0, 1e-5, 0)).toBeCloseTo(25, 6);
	});
});

describe('pointNearStroke', () => {
	it('hits points close to a stroke segment and misses distant points', () => {
		const points = [
			{ x: 0, y: 0, pressure: 0.5 },
			{ x: 100, y: 0, pressure: 0.5 }
		];
		const stroke = {
			id: 's1',
			points,
			bounds: computeBounds(points, 4),
			color: '#111827',
			baseWidth: 4
		};

		expect(pointNearStroke(50, 5, stroke, 10)).toBe(true);
		expect(pointNearStroke(50, 25, stroke, 10)).toBe(false);
		expect(pointNearStroke(130, 0, stroke, 10)).toBe(false);
	});
});

describe('shrinkRectToStrokes', () => {
	const makeStroke = (id: string, pts: Array<[number, number]>, baseWidth = 4) => {
		const points = pts.map(([x, y]) => ({ x, y, pressure: 0.5 }));
		return {
			id,
			points,
			bounds: computeBounds(points, baseWidth),
			color: '#171614',
			baseWidth
		};
	};

	it('returns null when there are no strokes or selection is empty', () => {
		const stroke = makeStroke('s1', [
			[10, 10],
			[20, 20]
		]);
		expect(shrinkRectToStrokes([], { x: 0, y: 0, width: 100, height: 100 })).toBeNull();
		expect(shrinkRectToStrokes([stroke], { x: 50, y: 50, width: 100, height: 100 })).toBeNull();
		expect(shrinkRectToStrokes([stroke], { x: 0, y: 0, width: 0, height: 100 })).toBeNull();
	});

	it('shrinks a loose selection tightly around enclosed strokes including stroke radius', () => {
		const s1 = makeStroke(
			's1',
			[
				[50, 60],
				[90, 80]
			],
			4
		);
		const s2 = makeStroke(
			's2',
			[
				[100, 70],
				[120, 110]
			],
			4
		);
		const outside = makeStroke('s3', [
			[300, 300],
			[350, 350]
		]);

		const r = 4 * 0.65;
		const tight = shrinkRectToStrokes([s1, s2, outside], {
			x: 0,
			y: 0,
			width: 250,
			height: 250
		});

		expect(tight).not.toBeNull();
		expect(tight!.x).toBeCloseTo(50 - r, 6);
		expect(tight!.y).toBeCloseTo(60 - r, 6);
		expect(tight!.width).toBeCloseTo(120 + r - (50 - r), 6);
		expect(tight!.height).toBeCloseTo(110 + r - (60 - r), 6);
	});

	it('handles single-point strokes (dots) inside the selection', () => {
		const dot = makeStroke('dot', [[40, 50]], 4);
		const r = 4 * 0.65;
		const tight = shrinkRectToStrokes([dot], { x: 0, y: 0, width: 100, height: 100 });

		expect(tight).not.toBeNull();
		expect(tight!.x).toBeCloseTo(40 - r, 6);
		expect(tight!.y).toBeCloseTo(50 - r, 6);
		expect(tight!.width).toBeCloseTo(r * 2, 6);
		expect(tight!.height).toBeCloseTo(r * 2, 6);
	});

	it('clamps partially overlapping strokes to the drawn rectangle', () => {
		const partial = makeStroke(
			'partial',
			[
				[50, 50],
				[200, 50]
			],
			4
		);
		const r = 4 * 0.65;
		const tight = shrinkRectToStrokes([partial], { x: 0, y: 0, width: 100, height: 100 });

		expect(tight).not.toBeNull();
		expect(tight!.x).toBeCloseTo(50 - r, 6);
		expect(tight!.y).toBeCloseTo(50 - r, 6);
		expect(tight!.x + tight!.width).toBeCloseTo(100, 6);
		expect(tight!.height).toBeCloseTo(r * 2, 6);
	});

	it('detects a segment crossing the selection when both endpoints are outside', () => {
		const crossing = makeStroke(
			'crossing',
			[
				[0, 50],
				[200, 50]
			],
			4
		);
		const r = 4 * 0.65;
		const tight = shrinkRectToStrokes([crossing], { x: 40, y: 20, width: 80, height: 60 });

		expect(tight).not.toBeNull();
		expect(tight!.x).toBeCloseTo(40, 6);
		expect(tight!.width).toBeCloseTo(80, 6);
		expect(tight!.y).toBeCloseTo(50 - r, 6);
		expect(tight!.height).toBeCloseTo(r * 2, 6);
	});
});

describe('placeTiledRect', () => {
	const viewport = { x: 0, y: 0, width: 1000, height: 600 };

	it('places the first rect centered at anchorCenter', () => {
		const rect = placeTiledRect({ x: 500, y: 300 }, 200, 100, [], viewport, 20);
		expect(rect).toEqual({ x: 400, y: 250, width: 200, height: 100 });
	});

	it('stacks below an existing overlapping rect with gap', () => {
		const first = { x: 400, y: 250, width: 200, height: 100 };
		const second = placeTiledRect({ x: 500, y: 300 }, 200, 100, [first], viewport, 20);
		expect(second).toEqual({ x: 400, y: 370, width: 200, height: 100 });
	});

	it('wraps to a new column to the right when vertical space runs out', () => {
		const first = { x: 400, y: 250, width: 200, height: 100 };
		const second = { x: 400, y: 370, width: 200, height: 100 };
		const third = placeTiledRect({ x: 500, y: 300 }, 200, 100, [first, second], viewport, 20);
		expect(third).toEqual({ x: 620, y: 250, width: 200, height: 100 });
	});
});
