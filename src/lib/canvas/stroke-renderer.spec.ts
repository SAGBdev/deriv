import { describe, expect, it, vi } from 'vitest';
import { computeBounds } from './geometry';
import { drawStroke } from './stroke-renderer';

function createRecordingContext() {
	const ops: Array<[string, ...number[]]> = [];
	const lineTo = vi.fn((x: number, y: number) => ops.push(['L', x, y]));
	const closePath = vi.fn();
	const quadraticCurveTo = vi.fn();
	const stroke = vi.fn();
	const arc = vi.fn((x: number, y: number, r: number) => ops.push(['A', x, y, r]));
	const fill = vi.fn();
	const ctx = {
		save: vi.fn(),
		restore: vi.fn(),
		beginPath: vi.fn(),
		moveTo: vi.fn((x: number, y: number) => ops.push(['M', x, y])),
		lineTo,
		closePath,
		quadraticCurveTo,
		stroke,
		arc,
		fill,
		lineCap: 'butt',
		lineJoin: 'miter',
		lineWidth: 1,
		strokeStyle: '',
		fillStyle: ''
	} as unknown as CanvasRenderingContext2D;
	return { ctx, ops, lineTo, closePath, quadraticCurveTo, stroke, arc, fill };
}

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

		const { ctx } = createRecordingContext();

		drawStroke(ctx, stroke);
		expect(ctx.strokeStyle).toBe('#111827');

		drawStroke(ctx, stroke, '#f1f5f9');
		expect(ctx.strokeStyle).toBe('#f1f5f9');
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

		const { ctx, quadraticCurveTo, stroke: strokeFn } = createRecordingContext();

		drawStroke(ctx, stroke, '#000000', { uniformWidth: 3.5 });
		expect(ctx.strokeStyle).toBe('#000000');
		expect(ctx.lineWidth).toBe(3.5);
		expect(quadraticCurveTo).toHaveBeenCalledTimes(2);
		expect(quadraticCurveTo).toHaveBeenNthCalledWith(1, 10, 20, 20, 15);
		expect(quadraticCurveTo).toHaveBeenNthCalledWith(2, 30, 10, 35, 20);
		expect(strokeFn).toHaveBeenCalledTimes(1);
	});

	it('renders multi-point strokes as a filled variable-width ribbon with round caps when Path2D is absent', () => {
		vi.stubGlobal('Path2D', undefined);
		try {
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

			const { ctx, ops, stroke: strokeFn, closePath, arc, fill } = createRecordingContext();

			drawStroke(ctx, stroke);
			expect(strokeFn).not.toHaveBeenCalled();
			expect(closePath).toHaveBeenCalledTimes(1);
			expect(arc).toHaveBeenCalledTimes(2);
			expect(fill).toHaveBeenCalledTimes(3);

			// Fallback cached draw matches uncached ribbon geometry exactly
			const uncached = createRecordingContext();
			drawStroke(uncached.ctx, stroke, undefined, { skipCache: true });
			expect(ops).toEqual(uncached.ops);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	class MockPath2D {
		static instances: MockPath2D[] = [];
		moveToCalls = 0;
		lineToCalls = 0;
		arcCalls = 0;
		arcAnticlockwiseArgs: Array<boolean | undefined> = [];
		closePathCalls = 0;
		constructor() {
			MockPath2D.instances.push(this);
		}
		moveTo() {
			this.moveToCalls++;
		}
		lineTo() {
			this.lineToCalls++;
		}
		arc(
			_x: number,
			_y: number,
			_r: number,
			_startAngle: number,
			_endAngle: number,
			anticlockwise?: boolean
		) {
			this.arcCalls++;
			this.arcAnticlockwiseArgs.push(anticlockwise);
		}
		closePath() {
			this.closePathCalls++;
		}
	}

	it('caches Path2D geometry across repeated frames and invalidates on point mutation or uniformWidth', () => {
		const pathInstances: MockPath2D[] = [];
		MockPath2D.instances = pathInstances;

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

			const { ctx, fill: fillFn, lineTo: lineToFn, stroke: strokeFn } = createRecordingContext();

			// Frame 1: builds Path2D and fills once
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(1);
			expect(pathInstances[0].arcAnticlockwiseArgs).toEqual([true, true]);
			expect(fillFn).toHaveBeenCalledTimes(1);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[0]);
			expect(lineToFn).not.toHaveBeenCalled();

			// Frame 2: reuses exact cached Path2D with 1 fill and 0 lineTo calls
			fillFn.mockClear();
			lineToFn.mockClear();
			drawStroke(ctx, stroke, '#e8e6e2');
			expect(pathInstances).toHaveLength(1);
			expect(fillFn).toHaveBeenCalledTimes(1);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[0]);
			expect(lineToFn).not.toHaveBeenCalled();
			expect(ctx.fillStyle).toBe('#e8e6e2');

			// Appending a point invalidates the cache and builds a new Path2D
			stroke.points.push({ x: 80, y: 25, pressure: 0.4 });
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(2);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[1]);

			// Translating coordinates in place invalidates the cache
			for (const p of stroke.points) {
				p.x += 50;
				p.y += 20;
			}
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(3);

			// uniformWidth bypasses the variable-width Path2D cache
			fillFn.mockClear();
			strokeFn.mockClear();
			drawStroke(ctx, stroke, '#000000', { uniformWidth: 3 });
			expect(pathInstances).toHaveLength(3);
			expect(fillFn).not.toHaveBeenCalled();
			expect(strokeFn).toHaveBeenCalledTimes(1);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('incremental ribbon builder matches full tessellation across short, stabilized, and uniformPressure transitions without Path2D', () => {
		vi.stubGlobal('Path2D', undefined);
		try {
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

				const inc = createRecordingContext();
				drawStroke(inc.ctx, liveStroke, undefined, { incremental: true });

				const full = createRecordingContext();
				drawStroke(full.ctx, liveStroke, undefined, { skipCache: true });

				expect(inc.ops.length).toBe(full.ops.length);
				for (let i = 0; i < full.ops.length; i++) {
					expect(inc.ops[i][0]).toBe(full.ops[i][0]);
					for (let j = 1; j < full.ops[i].length; j++) {
						expect(inc.ops[i][j]).toBeCloseTo(full.ops[i][j] as number, 6);
					}
				}
			}
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('freezes finalized segments into a single Path2D and invalidates when uniformPressure flips', () => {
		const pathInstances: MockPath2D[] = [];
		MockPath2D.instances = pathInstances;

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

			const { ctx, lineTo: lineToFn, fill: fillFn } = createRecordingContext();

			// First stabilized draw freezes prefix into Path2D[0]
			drawStroke(ctx, stroke, undefined, { incremental: true });
			expect(pathInstances).toHaveLength(1);
			expect(pathInstances[0].arcAnticlockwiseArgs).toEqual([true]);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[0]);
			const firstPathLineTo = pathInstances[0].lineToCalls;

			// Appending more uniform-pressure points reuses the exact same Path2D instance and only adds the new strip
			lineToFn.mockClear();
			for (let i = 15; i < 40; i++) {
				stroke.points.push({ x: i * 10, y: Math.cos(i * 0.3) * 12, pressure: 0.5 });
				drawStroke(ctx, stroke, undefined, { incremental: true });
			}
			expect(pathInstances).toHaveLength(1);
			expect(pathInstances[0].lineToCalls).toBeGreaterThan(firstPathLineTo);

			// Tail drawn per frame is bounded (much smaller than the full 40-point ~320-edge ribbon)
			lineToFn.mockClear();
			stroke.points.push({ x: 400, y: 0, pressure: 0.5 });
			drawStroke(ctx, stroke, undefined, { incremental: true });
			expect(lineToFn.mock.calls.length).toBeLessThan(60);

			// A variable pressure point flips uniformPressure to false and rebuilds into a fresh Path2D
			stroke.points.push({ x: 410, y: 0, pressure: 0.9 });
			drawStroke(ctx, stroke, undefined, { incremental: true });
			expect(pathInstances).toHaveLength(2);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[1]);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('invalidates cached batch Path2D on interior point coordinate and pressure mutations', () => {
		const pathInstances: MockPath2D[] = [];
		MockPath2D.instances = pathInstances;

		vi.stubGlobal('Path2D', MockPath2D);
		try {
			const points = [
				{ x: 0, y: 0, pressure: 0.5 },
				{ x: 20, y: 10, pressure: 0.5 },
				{ x: 40, y: 20, pressure: 0.5 },
				{ x: 60, y: 15, pressure: 0.5 },
				{ x: 80, y: 10, pressure: 0.5 }
			];
			const stroke = {
				id: 's-interior-mutation',
				points,
				bounds: computeBounds(points, 4),
				color: '#171614',
				baseWidth: 4
			};

			const { ctx } = createRecordingContext();
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(1);

			// Mutating interior (middle) coordinate invalidates the cache
			stroke.points[2].y += 12;
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(2);

			// Mutating interior (middle) pressure invalidates the cache
			stroke.points[2].pressure = 0.95;
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(3);

			// Repeated draw without mutation reuses the cached Path2D
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(3);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('transitions cleanly from incremental cache to cached batch rendering and releases incremental state', () => {
		const pathInstances: MockPath2D[] = [];
		MockPath2D.instances = pathInstances;

		vi.stubGlobal('Path2D', MockPath2D);
		try {
			const points = Array.from({ length: 18 }, (_, i) => ({
				x: i * 10,
				y: Math.sin(i * 0.3) * 14,
				pressure: 0.5
			}));
			const stroke = {
				id: 's-transition',
				points,
				bounds: computeBounds(points, 4),
				color: '#171614',
				baseWidth: 4
			};

			const { ctx, fill: fillFn, lineTo: lineToFn } = createRecordingContext();

			// Live drawing builds incremental Path2D[0]
			drawStroke(ctx, stroke, undefined, { incremental: true });
			expect(pathInstances).toHaveLength(1);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[0]);

			// Commit switches to cached batch mode -> builds Path2D[1] and drops incremental state
			fillFn.mockClear();
			lineToFn.mockClear();
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(2);
			expect(fillFn).toHaveBeenCalledTimes(1);
			expect(fillFn).toHaveBeenLastCalledWith(pathInstances[1]);
			expect(lineToFn).not.toHaveBeenCalled();

			// Subsequent cached batch draw reuses Path2D[1]
			fillFn.mockClear();
			drawStroke(ctx, stroke);
			expect(pathInstances).toHaveLength(2);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[1]);

			// Re-entering incremental mode starts fresh (proving prior incremental state was released)
			drawStroke(ctx, stroke, undefined, { incremental: true });
			expect(pathInstances).toHaveLength(3);
			expect(fillFn).toHaveBeenCalledWith(pathInstances[2]);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
