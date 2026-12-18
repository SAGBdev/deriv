import { describe, expect, it, vi } from 'vitest';
import {
	computeBounds,
	drawStroke,
	fitCameraToRects,
	normalizeRect,
	placeTiledRect,
	pointNearStroke,
	rectsIntersect,
	screenToWorld,
	shrinkRectToStrokes,
	worldToScreen,
	zoomAtPoint
} from './camera';

describe('camera transforms', () => {
	it('round-trips screenToWorld and worldToScreen across pan and zoom', () => {
		const camera = { x: -120, y: 45, zoom: 2.5 };
		const world = screenToWorld(300, 180, camera);
		const screen = worldToScreen(world.x, world.y, camera);

		expect(screen.x).toBeCloseTo(300, 6);
		expect(screen.y).toBeCloseTo(180, 6);
	});

	it('keeps the world point under the cursor fixed when zooming', () => {
		const camera = { x: 50, y: -30, zoom: 1.2 };
		const sx = 420;
		const sy = 260;

		const worldBefore = screenToWorld(sx, sy, camera);
		const zoomed = zoomAtPoint(camera, sx, sy, 1.8);
		const worldAfter = screenToWorld(sx, sy, zoomed);

		expect(zoomed.zoom).toBeCloseTo(2.16, 6);
		expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6);
		expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6);
	});

	it('clamps zoom to min and max bounds', () => {
		const camera = { x: 0, y: 0, zoom: 1 };
		expect(zoomAtPoint(camera, 0, 0, 100, 0.1, 8).zoom).toBe(8);
		expect(zoomAtPoint(camera, 0, 0, 0.001, 0.1, 8).zoom).toBe(0.1);
	});
});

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

describe('drawStroke', () => {
	it('uses stroke.color by default and respects colorOverride when provided', () => {
		const points = [
			{ x: 0, y: 0, pressure: 0.5 },
			{ x: 10, y: 10, pressure: 0.5 }
		];
		const stroke = {
			id: 's-draw',
			points,
			bounds: computeBounds(points, 2),
			color: '#111827',
			baseWidth: 4
		};

		const mockCtx = {
			save: vi.fn(),
			restore: vi.fn(),
			beginPath: vi.fn(),
			moveTo: vi.fn(),
			lineTo: vi.fn(),
			stroke: vi.fn(),
			arc: vi.fn(),
			fill: vi.fn(),
			lineCap: 'butt',
			lineJoin: 'miter',
			lineWidth: 1,
			strokeStyle: '',
			fillStyle: ''
		} as unknown as CanvasRenderingContext2D;

		drawStroke(mockCtx, stroke);
		expect(mockCtx.strokeStyle).toBe('#111827');

		drawStroke(mockCtx, stroke, '#f1f5f9');
		expect(mockCtx.strokeStyle).toBe('#f1f5f9');
	});

	it('renders batched constant-width quadratic curves when uniformWidth is set', () => {
		const points = [
			{ x: 0, y: 0, pressure: 0.2 },
			{ x: 10, y: 20, pressure: 0.6 },
			{ x: 30, y: 10, pressure: 0.9 },
			{ x: 40, y: 30, pressure: 0.3 }
		];
		const stroke = {
			id: 's-curve-uniform-override',
			points,
			bounds: computeBounds(points, 2),
			color: '#171614',
			baseWidth: 9
		};

		const quadraticCurveTo = vi.fn();
		const strokeFn = vi.fn();
		const mockCtx = {
			save: vi.fn(),
			restore: vi.fn(),
			beginPath: vi.fn(),
			moveTo: vi.fn(),
			lineTo: vi.fn(),
			quadraticCurveTo,
			stroke: strokeFn,
			arc: vi.fn(),
			fill: vi.fn(),
			lineCap: 'butt',
			lineJoin: 'miter',
			lineWidth: 1,
			strokeStyle: '',
			fillStyle: ''
		} as unknown as CanvasRenderingContext2D;

		drawStroke(mockCtx, stroke, '#000000', { uniformWidth: 3.5 });
		expect(mockCtx.strokeStyle).toBe('#000000');
		expect(mockCtx.lineWidth).toBe(3.5);
		expect(quadraticCurveTo).toHaveBeenCalledTimes(2);
		expect(quadraticCurveTo).toHaveBeenNthCalledWith(1, 10, 20, 20, 15);
		expect(quadraticCurveTo).toHaveBeenNthCalledWith(2, 30, 10, 35, 20);
		expect(strokeFn).toHaveBeenCalledTimes(1);
	});

	it('renders multi-point strokes as a filled variable-width ribbon with round caps', () => {
		const points = [
			{ x: 0, y: 0, pressure: 0.2 },
			{ x: 10, y: 20, pressure: 0.6 },
			{ x: 30, y: 10, pressure: 0.9 }
		];
		const stroke = {
			id: 's-curve-ribbon',
			points,
			bounds: computeBounds(points, 2),
			color: '#171614',
			baseWidth: 4.5
		};

		const fillFn = vi.fn();
		const closePathFn = vi.fn();
		const arcFn = vi.fn();
		const strokeFn = vi.fn();
		const mockCtx = {
			save: vi.fn(),
			restore: vi.fn(),
			beginPath: vi.fn(),
			moveTo: vi.fn(),
			lineTo: vi.fn(),
			closePath: closePathFn,
			quadraticCurveTo: vi.fn(),
			stroke: strokeFn,
			arc: arcFn,
			fill: fillFn,
			lineCap: 'butt',
			lineJoin: 'miter',
			lineWidth: 1,
			strokeStyle: '',
			fillStyle: ''
		} as unknown as CanvasRenderingContext2D;

		drawStroke(mockCtx, stroke);
		expect(strokeFn).not.toHaveBeenCalled();
		expect(closePathFn).toHaveBeenCalledTimes(1);
		expect(arcFn).toHaveBeenCalledTimes(2);
		expect(fillFn).toHaveBeenCalledTimes(3);
	});

	it('caches Path2D geometry across repeated frames and invalidates on point mutation or uniformWidth', () => {
		const pathInstances: MockPath2D[] = [];
		class MockPath2D {
			moveToCalls = 0;
			lineToCalls = 0;
			arcCalls = 0;
			closePathCalls = 0;
			constructor() {
				pathInstances.push(this);
			}
			moveTo() {
				this.moveToCalls++;
			}
			lineTo() {
				this.lineToCalls++;
			}
			arc() {
				this.arcCalls++;
			}
			closePath() {
				this.closePathCalls++;
			}
		}

		vi.stubGlobal('Path2D', MockPath2D);
		try {
			const points = [
				{ x: 0, y: 0, pressure: 0.3 },
				{ x: 20, y: 10, pressure: 0.6 },
				{ x: 40, y: 20, pressure: 0.8 },
				{ x: 60, y: 15, pressure: 0.5 }
			];
			const stroke = {
				id: 's-cached',
				points,
				bounds: computeBounds(points, 4),
				color: '#171614',
				baseWidth: 4.5
			};

			const lineToFn = vi.fn();
			const fillFn = vi.fn();
			const strokeFn = vi.fn();
			const mockCtx = {
				save: vi.fn(),
				restore: vi.fn(),
				beginPath: vi.fn(),
				moveTo: vi.fn(),
				lineTo: lineToFn,
				closePath: vi.fn(),
				quadraticCurveTo: vi.fn(),
				stroke: strokeFn,
				arc: vi.fn(),
				fill: fillFn,
				lineCap: 'butt',
				lineJoin: 'miter',
				lineWidth: 1,
				strokeStyle: '',
				fillStyle: ''
			} as unknown as CanvasRenderingContext2D;

			// Frame 1: builds Path2D and fills once
			drawStroke(mockCtx, stroke);
			expect(pathInstances).toHaveLength(1);
			expect(fillFn).toHaveBeenCalledTimes(1);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[0]);
			expect(lineToFn).not.toHaveBeenCalled();

			// Frame 2: reuses exact cached Path2D with 1 fill and 0 lineTo calls
			fillFn.mockClear();
			lineToFn.mockClear();
			drawStroke(mockCtx, stroke, '#e8e6e2');
			expect(pathInstances).toHaveLength(1);
			expect(fillFn).toHaveBeenCalledTimes(1);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[0]);
			expect(lineToFn).not.toHaveBeenCalled();
			expect(mockCtx.fillStyle).toBe('#e8e6e2');

			// Appending a point invalidates the cache and builds a new Path2D
			stroke.points.push({ x: 80, y: 25, pressure: 0.4 });
			drawStroke(mockCtx, stroke);
			expect(pathInstances).toHaveLength(2);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[1]);

			// Translating coordinates in place invalidates the cache
			for (const p of stroke.points) {
				p.x += 50;
				p.y += 20;
			}
			drawStroke(mockCtx, stroke);
			expect(pathInstances).toHaveLength(3);

			// uniformWidth bypasses the variable-width Path2D cache
			fillFn.mockClear();
			strokeFn.mockClear();
			drawStroke(mockCtx, stroke, '#000000', { uniformWidth: 3 });
			expect(pathInstances).toHaveLength(3);
			expect(fillFn).not.toHaveBeenCalled();
			expect(strokeFn).toHaveBeenCalledTimes(1);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('incremental ribbon builder matches full tessellation across short, stabilized, and uniformPressure transitions without Path2D', () => {
		const recordOps = () => {
			const ops: Array<[string, ...number[]]> = [];
			const ctx = {
				save: vi.fn(),
				restore: vi.fn(),
				beginPath: vi.fn(),
				moveTo: (x: number, y: number) => ops.push(['M', x, y]),
				lineTo: (x: number, y: number) => ops.push(['L', x, y]),
				closePath: vi.fn(),
				quadraticCurveTo: vi.fn(),
				stroke: vi.fn(),
				arc: (x: number, y: number, r: number) => ops.push(['A', x, y, r]),
				fill: vi.fn(),
				lineCap: 'butt',
				lineJoin: 'miter',
				lineWidth: 1,
				strokeStyle: '',
				fillStyle: ''
			} as unknown as CanvasRenderingContext2D;
			return { ctx, ops };
		};

		// Build a 30-point stroke that transitions from short -> stabilized -> variable pressure
		const allPoints = Array.from({ length: 30 }, (_, i) => ({
			x: i * 6,
			y: Math.sin(i * 0.4) * 18,
			pressure: i < 20 ? 0.5 : 0.25 + (i - 20) * 0.06
		}));

		const liveStroke = {
			id: 's-incremental-parity',
			points: allPoints.slice(0, 3),
			bounds: computeBounds(allPoints.slice(0, 3), 4),
			color: '#171614',
			baseWidth: 4
		};

		for (let count = 3; count <= allPoints.length; count++) {
			if (count > 3) {
				liveStroke.points.push(allPoints[count - 1]);
			}

			const inc = recordOps();
			drawStroke(inc.ctx, liveStroke, undefined, { incremental: true });

			const full = recordOps();
			drawStroke(full.ctx, liveStroke, undefined, { skipCache: true });

			expect(inc.ops.length).toBe(full.ops.length);
			for (let i = 0; i < full.ops.length; i++) {
				expect(inc.ops[i][0]).toBe(full.ops[i][0]);
				for (let j = 1; j < full.ops[i].length; j++) {
					expect(inc.ops[i][j]).toBeCloseTo(full.ops[i][j] as number, 6);
				}
			}
		}
	});

	it('freezes finalized segments into a single Path2D and invalidates when uniformPressure flips', () => {
		const pathInstances: MockPath2D[] = [];
		class MockPath2D {
			moveToCalls = 0;
			lineToCalls = 0;
			arcCalls = 0;
			closePathCalls = 0;
			constructor() {
				pathInstances.push(this);
			}
			moveTo() {
				this.moveToCalls++;
			}
			lineTo() {
				this.lineToCalls++;
			}
			arc() {
				this.arcCalls++;
			}
			closePath() {
				this.closePathCalls++;
			}
		}

		vi.stubGlobal('Path2D', MockPath2D);
		try {
			const points = Array.from({ length: 15 }, (_, i) => ({
				x: i * 10,
				y: Math.cos(i * 0.3) * 12,
				pressure: 0.5
			}));
			const stroke = {
				id: 's-incremental-path2d',
				points,
				bounds: computeBounds(points, 4),
				color: '#171614',
				baseWidth: 4
			};

			const lineToFn = vi.fn();
			const fillFn = vi.fn();
			const mockCtx = {
				save: vi.fn(),
				restore: vi.fn(),
				beginPath: vi.fn(),
				moveTo: vi.fn(),
				lineTo: lineToFn,
				closePath: vi.fn(),
				quadraticCurveTo: vi.fn(),
				stroke: vi.fn(),
				arc: vi.fn(),
				fill: fillFn,
				lineCap: 'butt',
				lineJoin: 'miter',
				lineWidth: 1,
				strokeStyle: '',
				fillStyle: ''
			} as unknown as CanvasRenderingContext2D;

			// First stabilized draw freezes prefix into Path2D[0]
			drawStroke(mockCtx, stroke, undefined, { incremental: true });
			expect(pathInstances).toHaveLength(1);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[0]);
			const firstPathLineTo = pathInstances[0].lineToCalls;

			// Appending more uniform-pressure points reuses the exact same Path2D instance and only adds the new strip
			lineToFn.mockClear();
			for (let i = 15; i < 40; i++) {
				stroke.points.push({ x: i * 10, y: Math.cos(i * 0.3) * 12, pressure: 0.5 });
				drawStroke(mockCtx, stroke, undefined, { incremental: true });
			}
			expect(pathInstances).toHaveLength(1);
			expect(pathInstances[0].lineToCalls).toBeGreaterThan(firstPathLineTo);

			// Tail drawn per frame is bounded (much smaller than the full 40-point ~320-edge ribbon)
			lineToFn.mockClear();
			stroke.points.push({ x: 400, y: 0, pressure: 0.5 });
			drawStroke(mockCtx, stroke, undefined, { incremental: true });
			expect(lineToFn.mock.calls.length).toBeLessThan(60);

			// A variable pressure point flips uniformPressure to false and rebuilds into a fresh Path2D
			stroke.points.push({ x: 410, y: 0, pressure: 0.9 });
			drawStroke(mockCtx, stroke, undefined, { incremental: true });
			expect(pathInstances).toHaveLength(2);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[1]);
		} finally {
			vi.unstubAllGlobals();
		}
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

describe('fitCameraToRects', () => {
	it('resets to origin when no rects are present', () => {
		expect(fitCameraToRects([], 1000, 800)).toEqual({ x: 0, y: 0, zoom: 1 });
	});

	it('centers and fits multiple rects inside the viewport', () => {
		const cam = fitCameraToRects(
			[
				{ x: 1000, y: 500, width: 200, height: 100 },
				{ x: 2000, y: 1500, width: 200, height: 100 }
			],
			1000,
			800,
			50
		);
		// Content bounds: x=[1000..2200] (w=1200, cx=1600), y=[500..1600] (h=1100, cy=1050)
		// Usable: 900x700 -> zoom = min(900/1200, 700/1100) = 700/1100
		expect(cam.zoom).toBeCloseTo(700 / 1100, 6);
		const centerScreen = worldToScreen(1600, 1050, cam);
		expect(centerScreen.x).toBeCloseTo(500, 5);
		expect(centerScreen.y).toBeCloseTo(400, 5);
	});
});
