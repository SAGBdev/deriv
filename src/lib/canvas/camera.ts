import type { Camera, Point, Rect, Stroke } from './types';

export function screenToWorld(sx: number, sy: number, camera: Camera): { x: number; y: number } {
	return {
		x: sx / camera.zoom + camera.x,
		y: sy / camera.zoom + camera.y
	};
}

export function worldToScreen(wx: number, wy: number, camera: Camera): { x: number; y: number } {
	return {
		x: (wx - camera.x) * camera.zoom,
		y: (wy - camera.y) * camera.zoom
	};
}

export function zoomAtPoint(
	camera: Camera,
	screenX: number,
	screenY: number,
	zoomFactor: number,
	minZoom = 0.1,
	maxZoom = 8
): Camera {
	const nextZoom = Math.min(maxZoom, Math.max(minZoom, camera.zoom * zoomFactor));
	if (nextZoom === camera.zoom) return camera;

	const worldBefore = screenToWorld(screenX, screenY, camera);
	return {
		x: worldBefore.x - screenX / nextZoom,
		y: worldBefore.y - screenY / nextZoom,
		zoom: nextZoom
	};
}

export function applyCameraTransform(ctx: CanvasRenderingContext2D, camera: Camera, dpr = 1): void {
	const scale = camera.zoom * dpr;
	ctx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Rect {
	const x = Math.min(x1, x2);
	const y = Math.min(y1, y2);
	return {
		x,
		y,
		width: Math.abs(x2 - x1),
		height: Math.abs(y2 - y1)
	};
}

export function computeBounds(points: readonly Point[], pad = 0): Rect {
	if (points.length === 0) {
		return { x: 0, y: 0, width: 0, height: 0 };
	}

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;

	for (const pt of points) {
		if (pt.x < minX) minX = pt.x;
		if (pt.y < minY) minY = pt.y;
		if (pt.x > maxX) maxX = pt.x;
		if (pt.y > maxY) maxY = pt.y;
	}

	return {
		x: minX - pad,
		y: minY - pad,
		width: maxX - minX + pad * 2,
		height: maxY - minY + pad * 2
	};
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
	return (
		a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
	);
}

function clipSegmentToRect(
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	minX: number,
	minY: number,
	maxX: number,
	maxY: number
): [number, number] | null {
	const dx = x1 - x0;
	const dy = y1 - y0;
	let t0 = 0;
	let t1 = 1;

	const edges: [number, number][] = [
		[-dx, x0 - minX],
		[dx, maxX - x0],
		[-dy, y0 - minY],
		[dy, maxY - y0]
	];

	for (const [p, q] of edges) {
		if (p === 0) {
			if (q < 0) return null;
		} else {
			const r = q / p;
			if (p < 0) {
				if (r > t1) return null;
				if (r > t0) t0 = r;
			} else {
				if (r < t0) return null;
				if (r < t1) t1 = r;
			}
		}
	}

	return [t0, t1];
}

export function shrinkRectToStrokes(strokes: readonly Stroke[], rect: Rect): Rect | null {
	if (rect.width <= 0 || rect.height <= 0) return null;

	const rectRight = rect.x + rect.width;
	const rectBottom = rect.y + rect.height;

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;

	const includeBox = (bx0: number, by0: number, bx1: number, by1: number) => {
		const cx0 = Math.max(rect.x, bx0);
		const cy0 = Math.max(rect.y, by0);
		const cx1 = Math.min(rectRight, bx1);
		const cy1 = Math.min(rectBottom, by1);
		if (cx0 <= cx1 && cy0 <= cy1) {
			if (cx0 < minX) minX = cx0;
			if (cy0 < minY) minY = cy0;
			if (cx1 > maxX) maxX = cx1;
			if (cy1 > maxY) maxY = cy1;
		}
	};

	for (const stroke of strokes) {
		if (stroke.points.length === 0 || !rectsIntersect(stroke.bounds, rect)) continue;

		const r = stroke.baseWidth * 0.65;
		const expMinX = rect.x - r;
		const expMinY = rect.y - r;
		const expMaxX = rectRight + r;
		const expMaxY = rectBottom + r;

		const { points } = stroke;
		if (points.length === 1) {
			const pt = points[0];
			if (pt.x >= expMinX && pt.x <= expMaxX && pt.y >= expMinY && pt.y <= expMaxY) {
				includeBox(pt.x - r, pt.y - r, pt.x + r, pt.y + r);
			}
			continue;
		}

		for (let i = 1; i < points.length; i++) {
			const a = points[i - 1];
			const b = points[i];
			const clipped = clipSegmentToRect(a.x, a.y, b.x, b.y, expMinX, expMinY, expMaxX, expMaxY);
			if (!clipped) continue;

			const [t0, t1] = clipped;
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const x0 = a.x + t0 * dx;
			const y0 = a.y + t0 * dy;
			const x1 = a.x + t1 * dx;
			const y1 = a.y + t1 * dy;

			includeBox(
				Math.min(x0, x1) - r,
				Math.min(y0, y1) - r,
				Math.max(x0, x1) + r,
				Math.max(y0, y1) + r
			);
		}
	}

	if (maxX < minX || maxY < minY) return null;

	return {
		x: minX,
		y: minY,
		width: maxX - minX,
		height: maxY - minY
	};
}

function distToSegmentSquared(
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number
): number {
	const dx = bx - ax;
	const dy = by - ay;
	const lenSq = dx * dx + dy * dy;
	if (lenSq === 0) {
		const ex = px - ax;
		const ey = py - ay;
		return ex * ex + ey * ey;
	}
	const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
	const projX = ax + t * dx;
	const projY = ay + t * dy;
	const ex = px - projX;
	const ey = py - projY;
	return ex * ex + ey * ey;
}

export function pointNearStroke(wx: number, wy: number, stroke: Stroke, radius: number): boolean {
	const hitRadius = radius + stroke.baseWidth * 0.65;
	const b = stroke.bounds;
	if (
		wx < b.x - hitRadius ||
		wx > b.x + b.width + hitRadius ||
		wy < b.y - hitRadius ||
		wy > b.y + b.height + hitRadius
	) {
		return false;
	}

	const { points } = stroke;
	if (points.length === 0) return false;

	const hitRadiusSq = hitRadius * hitRadius;
	if (points.length === 1) {
		const dx = wx - points[0].x;
		const dy = wy - points[0].y;
		return dx * dx + dy * dy <= hitRadiusSq;
	}

	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const curr = points[i];
		if (distToSegmentSquared(wx, wy, prev.x, prev.y, curr.x, curr.y) <= hitRadiusSq) {
			return true;
		}
	}

	return false;
}

export interface DrawStrokeOptions {
	/** Render with a single uniform line width (used for normalized OCR export). */
	uniformWidth?: number;
	/** Skip reading/writing the geometry cache (used for actively drawn strokes). */
	skipCache?: boolean;
	/** Incrementally build and freeze finalized ribbon segments for actively drawn strokes. */
	incremental?: boolean;
}

interface RibbonSample {
	x: number;
	y: number;
	r: number;
}

interface CachedStrokeGeometry {
	pointCount: number;
	baseWidth: number;
	firstX: number;
	firstY: number;
	lastX: number;
	lastY: number;
	path: Path2D | null;
	leftX: Float64Array;
	leftY: Float64Array;
	rightX: Float64Array;
	rightY: Float64Array;
	startX: number;
	startY: number;
	startR: number;
	endX: number;
	endY: number;
	endR: number;
	singleDot: boolean;
}

const strokeGeometryCache = new WeakMap<Stroke, CachedStrokeGeometry>();

interface IncrementalStrokeState {
	baseWidth: number;
	firstX: number;
	firstY: number;
	firstPressure: number;
	processedPoints: number;
	uniformPressure: boolean;
	segLens: number[];
	cumLen: number[];
	velocityFactors: number[];
	totalLen: number;
	frozenPointCursor: number;
	prevMidX: number;
	prevMidY: number;
	prevMidR: number;
	frozenSamples: RibbonSample[];
	frozenNormalCount: number;
	frozenPath: Path2D | null;
	frozenLeftX: number[];
	frozenLeftY: number[];
	frozenRightX: number[];
	frozenRightY: number[];
	startCapBaked: boolean;
}

const incrementalStrokeCache = new WeakMap<Stroke, IncrementalStrokeState>();

const RIBBON_CURVE_STEPS = 4;

export function strokeWidthForPressure(baseWidth: number, pressure: number): number {
	const clamped = Math.min(1, Math.max(0.05, pressure));
	return baseWidth * (0.4 + 0.9 * clamped);
}

function smoothstep(t: number): number {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
}

function computePointRadii(
	points: readonly Point[],
	baseWidth: number,
	uniformPressure: boolean
): number[] {
	const n = points.length;
	const cumLen = new Float64Array(n);
	const segLens = new Float64Array(n);
	let totalLen = 0;

	for (let i = 1; i < n; i++) {
		const seg = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
		segLens[i] = seg;
		totalLen += seg;
		cumLen[i] = totalLen;
	}

	const applyTaper = totalLen >= Math.max(12, baseWidth * 3);
	const taperLen = Math.min(totalLen * 0.22, Math.max(8, baseWidth * 2.5));
	const radii = new Array<number>(n);

	let prevVelocityFactor = 1;
	for (let i = 0; i < n; i++) {
		let width = strokeWidthForPressure(baseWidth, points[i].pressure);

		if (uniformPressure && i > 0) {
			// Smoother emits points proportional to speed; fast strokes thin subtly.
			const normalizedDist = segLens[i] / Math.max(1.5, baseWidth * 1.4);
			const targetFactor = Math.max(0.84, Math.min(1.04, 1.04 - normalizedDist * 0.08));
			prevVelocityFactor += (targetFactor - prevVelocityFactor) * 0.35;
			width *= prevVelocityFactor;
		}

		if (applyTaper && taperLen > 0) {
			const startFactor = 0.72 + 0.28 * smoothstep(cumLen[i] / taperLen);
			const endFactor = 0.66 + 0.34 * smoothstep((totalLen - cumLen[i]) / taperLen);
			width *= Math.min(startFactor, endFactor);
		}

		radii[i] = Math.max(0.35, width / 2);
	}

	return radii;
}

function buildRibbonSamples(points: readonly Point[], radii: readonly number[]): RibbonSample[] {
	const samples: RibbonSample[] = [{ x: points[0].x, y: points[0].y, r: radii[0] }];
	let prevX = points[0].x;
	let prevY = points[0].y;
	let prevR = radii[0];

	for (let i = 1; i < points.length - 1; i++) {
		const curr = points[i];
		const next = points[i + 1];
		const midX = (curr.x + next.x) / 2;
		const midY = (curr.y + next.y) / 2;
		const midR = (radii[i] + radii[i + 1]) / 2;

		for (let s = 1; s <= RIBBON_CURVE_STEPS; s++) {
			const t = s / RIBBON_CURVE_STEPS;
			const inv = 1 - t;
			const x = inv * inv * prevX + 2 * inv * t * curr.x + t * t * midX;
			const y = inv * inv * prevY + 2 * inv * t * curr.y + t * t * midY;
			const r = prevR + (midR - prevR) * t;
			const last = samples[samples.length - 1];
			if (Math.hypot(x - last.x, y - last.y) > 0.01) {
				samples.push({ x, y, r });
			}
		}

		prevX = midX;
		prevY = midY;
		prevR = midR;
	}

	const endPt = points[points.length - 1];
	const endR = radii[points.length - 1];
	const last = samples[samples.length - 1];
	if (Math.hypot(endPt.x - last.x, endPt.y - last.y) > 0.01) {
		samples.push({ x: endPt.x, y: endPt.y, r: endR });
	}

	return samples;
}

function drawVariableRibbon(ctx: CanvasRenderingContext2D, samples: readonly RibbonSample[]): void {
	if (samples.length === 0) return;
	if (samples.length === 1) {
		ctx.beginPath();
		ctx.arc(samples[0].x, samples[0].y, samples[0].r, 0, Math.PI * 2);
		ctx.fill();
		return;
	}

	const count = samples.length;
	const leftX = new Float64Array(count);
	const leftY = new Float64Array(count);
	const rightX = new Float64Array(count);
	const rightY = new Float64Array(count);

	for (let i = 0; i < count; i++) {
		const prev = samples[Math.max(0, i - 1)];
		const next = samples[Math.min(count - 1, i + 1)];
		const dx = next.x - prev.x;
		const dy = next.y - prev.y;
		const len = Math.hypot(dx, dy);
		const nx = len > 1e-6 ? -dy / len : 0;
		const ny = len > 1e-6 ? dx / len : 1;
		const r = samples[i].r;
		leftX[i] = samples[i].x + nx * r;
		leftY[i] = samples[i].y + ny * r;
		rightX[i] = samples[i].x - nx * r;
		rightY[i] = samples[i].y - ny * r;
	}

	ctx.beginPath();
	ctx.moveTo(leftX[0], leftY[0]);
	for (let i = 1; i < count; i++) {
		ctx.lineTo(leftX[i], leftY[i]);
	}
	for (let i = count - 1; i >= 0; i--) {
		ctx.lineTo(rightX[i], rightY[i]);
	}
	ctx.closePath();
	ctx.fill();

	// Round start and end caps for seamless gel-pen ends
	const first = samples[0];
	ctx.beginPath();
	ctx.arc(first.x, first.y, first.r, 0, Math.PI * 2);
	ctx.fill();

	const last = samples[count - 1];
	ctx.beginPath();
	ctx.arc(last.x, last.y, last.r, 0, Math.PI * 2);
	ctx.fill();
}

function buildStrokeGeometry(points: readonly Point[], baseWidth: number): CachedStrokeGeometry {
	const firstPressure = points[0].pressure;
	let uniformPressure = true;
	for (let i = 1; i < points.length; i++) {
		if (Math.abs(points[i].pressure - firstPressure) > 0.005) {
			uniformPressure = false;
			break;
		}
	}

	const radii = computePointRadii(points, baseWidth, uniformPressure);
	const samples = buildRibbonSamples(points, radii);
	const count = samples.length;
	const firstPt = points[0];
	const lastPt = points[points.length - 1];

	if (count === 0) {
		return {
			pointCount: points.length,
			baseWidth,
			firstX: firstPt.x,
			firstY: firstPt.y,
			lastX: lastPt.x,
			lastY: lastPt.y,
			path: null,
			leftX: new Float64Array(0),
			leftY: new Float64Array(0),
			rightX: new Float64Array(0),
			rightY: new Float64Array(0),
			startX: 0,
			startY: 0,
			startR: 0,
			endX: 0,
			endY: 0,
			endR: 0,
			singleDot: false
		};
	}

	if (count === 1) {
		const s = samples[0];
		let path: Path2D | null = null;
		if (typeof Path2D !== 'undefined') {
			path = new Path2D();
			path.arc(s.x, s.y, s.r, 0, Math.PI * 2);
		}
		return {
			pointCount: points.length,
			baseWidth,
			firstX: firstPt.x,
			firstY: firstPt.y,
			lastX: lastPt.x,
			lastY: lastPt.y,
			path,
			leftX: new Float64Array(0),
			leftY: new Float64Array(0),
			rightX: new Float64Array(0),
			rightY: new Float64Array(0),
			startX: s.x,
			startY: s.y,
			startR: s.r,
			endX: s.x,
			endY: s.y,
			endR: s.r,
			singleDot: true
		};
	}

	const leftX = new Float64Array(count);
	const leftY = new Float64Array(count);
	const rightX = new Float64Array(count);
	const rightY = new Float64Array(count);

	for (let i = 0; i < count; i++) {
		const prev = samples[Math.max(0, i - 1)];
		const next = samples[Math.min(count - 1, i + 1)];
		const dx = next.x - prev.x;
		const dy = next.y - prev.y;
		const len = Math.hypot(dx, dy);
		const nx = len > 1e-6 ? -dy / len : 0;
		const ny = len > 1e-6 ? dx / len : 1;
		const r = samples[i].r;
		leftX[i] = samples[i].x + nx * r;
		leftY[i] = samples[i].y + ny * r;
		rightX[i] = samples[i].x - nx * r;
		rightY[i] = samples[i].y - ny * r;
	}

	const first = samples[0];
	const last = samples[count - 1];

	let path: Path2D | null = null;
	if (typeof Path2D !== 'undefined') {
		path = new Path2D();
		path.moveTo(leftX[0], leftY[0]);
		for (let i = 1; i < count; i++) {
			path.lineTo(leftX[i], leftY[i]);
		}
		for (let i = count - 1; i >= 0; i--) {
			path.lineTo(rightX[i], rightY[i]);
		}
		path.closePath();

		// Round start and end caps for seamless gel-pen ends
		path.moveTo(first.x + first.r, first.y);
		path.arc(first.x, first.y, first.r, 0, Math.PI * 2);

		path.moveTo(last.x + last.r, last.y);
		path.arc(last.x, last.y, last.r, 0, Math.PI * 2);
	}

	return {
		pointCount: points.length,
		baseWidth,
		firstX: firstPt.x,
		firstY: firstPt.y,
		lastX: lastPt.x,
		lastY: lastPt.y,
		path,
		leftX,
		leftY,
		rightX,
		rightY,
		startX: first.x,
		startY: first.y,
		startR: first.r,
		endX: last.x,
		endY: last.y,
		endR: last.r,
		singleDot: false
	};
}

function drawCachedStrokeGeometry(ctx: CanvasRenderingContext2D, geom: CachedStrokeGeometry): void {
	if (geom.path !== null) {
		ctx.fill(geom.path);
		return;
	}

	if (geom.singleDot) {
		ctx.beginPath();
		ctx.arc(geom.startX, geom.startY, geom.startR, 0, Math.PI * 2);
		ctx.fill();
		return;
	}

	const count = geom.leftX.length;
	if (count === 0) return;

	ctx.beginPath();
	ctx.moveTo(geom.leftX[0], geom.leftY[0]);
	for (let i = 1; i < count; i++) {
		ctx.lineTo(geom.leftX[i], geom.leftY[i]);
	}
	for (let i = count - 1; i >= 0; i--) {
		ctx.lineTo(geom.rightX[i], geom.rightY[i]);
	}
	ctx.closePath();
	ctx.fill();

	// Round start and end caps for seamless gel-pen ends
	ctx.beginPath();
	ctx.arc(geom.startX, geom.startY, geom.startR, 0, Math.PI * 2);
	ctx.fill();

	ctx.beginPath();
	ctx.arc(geom.endX, geom.endY, geom.endR, 0, Math.PI * 2);
	ctx.fill();
}

function createIncrementalStrokeState(firstPt: Point, baseWidth: number): IncrementalStrokeState {
	return {
		baseWidth,
		firstX: firstPt.x,
		firstY: firstPt.y,
		firstPressure: firstPt.pressure,
		processedPoints: 1,
		uniformPressure: true,
		segLens: [0],
		cumLen: [0],
		velocityFactors: [1],
		totalLen: 0,
		frozenPointCursor: 1,
		prevMidX: firstPt.x,
		prevMidY: firstPt.y,
		prevMidR: 0,
		frozenSamples: [],
		frozenNormalCount: 0,
		frozenPath: null,
		frozenLeftX: [],
		frozenLeftY: [],
		frozenRightX: [],
		frozenRightY: [],
		startCapBaked: false
	};
}

function resetFrozenGeometry(state: IncrementalStrokeState): void {
	state.frozenPointCursor = 1;
	state.prevMidX = state.firstX;
	state.prevMidY = state.firstY;
	state.prevMidR = 0;
	state.frozenSamples = [];
	state.frozenNormalCount = 0;
	state.frozenPath = null;
	state.frozenLeftX = [];
	state.frozenLeftY = [];
	state.frozenRightX = [];
	state.frozenRightY = [];
	state.startCapBaked = false;
}

function radiusForIncrementalPoint(
	state: IncrementalStrokeState,
	points: readonly Point[],
	index: number,
	applyTaper: boolean,
	taperLen: number
): number {
	let width = strokeWidthForPressure(state.baseWidth, points[index].pressure);
	if (state.uniformPressure && index > 0) {
		width *= state.velocityFactors[index];
	}
	if (applyTaper && taperLen > 0) {
		const startFactor = 0.72 + 0.28 * smoothstep(state.cumLen[index] / taperLen);
		const endFactor = 0.66 + 0.34 * smoothstep((state.totalLen - state.cumLen[index]) / taperLen);
		width *= Math.min(startFactor, endFactor);
	}
	return Math.max(0.35, width / 2);
}

function drawIncrementalStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
	const { points, baseWidth } = stroke;
	const n = points.length;
	const firstPt = points[0];

	let state = incrementalStrokeCache.get(stroke);
	if (
		!state ||
		n < state.processedPoints ||
		state.baseWidth !== baseWidth ||
		state.firstX !== firstPt.x ||
		state.firstY !== firstPt.y ||
		state.firstPressure !== firstPt.pressure
	) {
		state = createIncrementalStrokeState(firstPt, baseWidth);
		incrementalStrokeCache.set(stroke, state);
	}

	const velDenom = Math.max(1.5, baseWidth * 1.4);
	for (let i = state.processedPoints; i < n; i++) {
		const seg = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
		state.segLens.push(seg);
		state.totalLen += seg;
		state.cumLen.push(state.totalLen);

		const normalizedDist = seg / velDenom;
		const targetFactor = Math.max(0.84, Math.min(1.04, 1.04 - normalizedDist * 0.08));
		const prevVf = state.velocityFactors[i - 1];
		state.velocityFactors.push(prevVf + (targetFactor - prevVf) * 0.35);

		if (state.uniformPressure && Math.abs(points[i].pressure - state.firstPressure) > 0.005) {
			state.uniformPressure = false;
			resetFrozenGeometry(state);
		}
	}
	state.processedPoints = n;

	const minTaperTotal = Math.max(12, baseWidth * 3);
	const maxTaperLen = Math.max(8, baseWidth * 2.5);
	const applyTaper = state.totalLen >= minTaperTotal;
	const taperLen = Math.min(state.totalLen * 0.22, maxTaperLen);
	const isStabilized = applyTaper && state.totalLen * 0.22 >= maxTaperLen;

	if (!isStabilized) {
		const radii = new Array<number>(n);
		for (let i = 0; i < n; i++) {
			radii[i] = radiusForIncrementalPoint(state, points, i, applyTaper, taperLen);
		}
		const samples = buildRibbonSamples(points, radii);
		drawVariableRibbon(ctx, samples);
		return;
	}

	// Initialize frozen prefix at point 0 once start taper has stabilized
	if (state.frozenSamples.length === 0) {
		const r0 = radiusForIncrementalPoint(state, points, 0, true, maxTaperLen);
		state.frozenSamples.push({ x: firstPt.x, y: firstPt.y, r: r0 });
		state.prevMidX = firstPt.x;
		state.prevMidY = firstPt.y;
		state.prevMidR = r0;
		state.frozenPointCursor = 1;
	}

	// Advance frozen curve segments whose control & midpoint radii are behind the trailing taper window
	while (
		state.frozenPointCursor < n - 1 &&
		state.totalLen - state.cumLen[state.frozenPointCursor + 1] >= maxTaperLen
	) {
		const i = state.frozenPointCursor;
		const curr = points[i];
		const next = points[i + 1];
		const ri = radiusForIncrementalPoint(state, points, i, true, maxTaperLen);
		const rNext = radiusForIncrementalPoint(state, points, i + 1, true, maxTaperLen);
		const midX = (curr.x + next.x) / 2;
		const midY = (curr.y + next.y) / 2;
		const midR = (ri + rNext) / 2;

		for (let s = 1; s <= RIBBON_CURVE_STEPS; s++) {
			const t = s / RIBBON_CURVE_STEPS;
			const inv = 1 - t;
			const x = inv * inv * state.prevMidX + 2 * inv * t * curr.x + t * t * midX;
			const y = inv * inv * state.prevMidY + 2 * inv * t * curr.y + t * t * midY;
			const r = state.prevMidR + (midR - state.prevMidR) * t;
			const last = state.frozenSamples[state.frozenSamples.length - 1];
			if (Math.hypot(x - last.x, y - last.y) > 0.01) {
				state.frozenSamples.push({ x, y, r });
			}
		}

		state.prevMidX = midX;
		state.prevMidY = midY;
		state.prevMidR = midR;
		state.frozenPointCursor = i + 1;
	}

	// Bake finalized sample normals (samples 0 .. M - 2 have both neighbors finalized)
	const frozenSampleCount = state.frozenSamples.length;
	const targetNormalCount = Math.max(0, frozenSampleCount - 1);
	if (targetNormalCount >= 2 && targetNormalCount > state.frozenNormalCount) {
		const prevNormalCount = state.frozenNormalCount;
		for (let k = prevNormalCount; k < targetNormalCount; k++) {
			const prev = state.frozenSamples[Math.max(0, k - 1)];
			const next = state.frozenSamples[k + 1];
			const dx = next.x - prev.x;
			const dy = next.y - prev.y;
			const len = Math.hypot(dx, dy);
			const nx = len > 1e-6 ? -dy / len : 0;
			const ny = len > 1e-6 ? dx / len : 1;
			const sample = state.frozenSamples[k];
			state.frozenLeftX.push(sample.x + nx * sample.r);
			state.frozenLeftY.push(sample.y + ny * sample.r);
			state.frozenRightX.push(sample.x - nx * sample.r);
			state.frozenRightY.push(sample.y - ny * sample.r);
		}

		if (typeof Path2D !== 'undefined') {
			if (state.frozenPath === null) {
				state.frozenPath = new Path2D();
			}
			const stripStart = Math.max(0, prevNormalCount - 1);
			const stripEnd = targetNormalCount - 1;
			state.frozenPath.moveTo(state.frozenLeftX[stripStart], state.frozenLeftY[stripStart]);
			for (let k = stripStart + 1; k <= stripEnd; k++) {
				state.frozenPath.lineTo(state.frozenLeftX[k], state.frozenLeftY[k]);
			}
			for (let k = stripEnd; k >= stripStart; k--) {
				state.frozenPath.lineTo(state.frozenRightX[k], state.frozenRightY[k]);
			}
			state.frozenPath.closePath();

			if (!state.startCapBaked) {
				const first = state.frozenSamples[0];
				state.frozenPath.moveTo(first.x + first.r, first.y);
				state.frozenPath.arc(first.x, first.y, first.r, 0, Math.PI * 2);
				state.startCapBaked = true;
			}
		}

		state.frozenNormalCount = targetNormalCount;
	}

	// Build trailing unfrozen samples starting from overlapStart
	const frozenNormalCount = state.frozenNormalCount;
	const overlapStart = frozenNormalCount >= 2 ? frozenNormalCount - 2 : 0;
	const tailSamples: RibbonSample[] = [];
	for (let k = overlapStart; k < frozenSampleCount; k++) {
		tailSamples.push(state.frozenSamples[k]);
	}

	let prevX = state.prevMidX;
	let prevY = state.prevMidY;
	let prevR = state.prevMidR;
	for (let i = state.frozenPointCursor; i < n - 1; i++) {
		const curr = points[i];
		const next = points[i + 1];
		const ri = radiusForIncrementalPoint(state, points, i, true, maxTaperLen);
		const rNext = radiusForIncrementalPoint(state, points, i + 1, true, maxTaperLen);
		const midX = (curr.x + next.x) / 2;
		const midY = (curr.y + next.y) / 2;
		const midR = (ri + rNext) / 2;

		for (let s = 1; s <= RIBBON_CURVE_STEPS; s++) {
			const t = s / RIBBON_CURVE_STEPS;
			const inv = 1 - t;
			const x = inv * inv * prevX + 2 * inv * t * curr.x + t * t * midX;
			const y = inv * inv * prevY + 2 * inv * t * curr.y + t * t * midY;
			const r = prevR + (midR - prevR) * t;
			const last = tailSamples[tailSamples.length - 1];
			if (Math.hypot(x - last.x, y - last.y) > 0.01) {
				tailSamples.push({ x, y, r });
			}
		}

		prevX = midX;
		prevY = midY;
		prevR = midR;
	}

	const endPt = points[n - 1];
	const endR = radiusForIncrementalPoint(state, points, n - 1, true, maxTaperLen);
	const lastTail = tailSamples[tailSamples.length - 1];
	if (Math.hypot(endPt.x - lastTail.x, endPt.y - lastTail.y) > 0.01) {
		tailSamples.push({ x: endPt.x, y: endPt.y, r: endR });
	}

	if (frozenNormalCount === 0) {
		drawVariableRibbon(ctx, tailSamples);
		return;
	}

	const tailCount = tailSamples.length;
	const tailLeftX = new Float64Array(tailCount);
	const tailLeftY = new Float64Array(tailCount);
	const tailRightX = new Float64Array(tailCount);
	const tailRightY = new Float64Array(tailCount);

	for (let j = 0; j < tailCount; j++) {
		const prev =
			j > 0
				? tailSamples[j - 1]
				: overlapStart > 0
					? state.frozenSamples[overlapStart - 1]
					: tailSamples[0];
		const next = j < tailCount - 1 ? tailSamples[j + 1] : tailSamples[j];
		const dx = next.x - prev.x;
		const dy = next.y - prev.y;
		const len = Math.hypot(dx, dy);
		const nx = len > 1e-6 ? -dy / len : 0;
		const ny = len > 1e-6 ? dx / len : 1;
		const r = tailSamples[j].r;
		tailLeftX[j] = tailSamples[j].x + nx * r;
		tailLeftY[j] = tailSamples[j].y + ny * r;
		tailRightX[j] = tailSamples[j].x - nx * r;
		tailRightY[j] = tailSamples[j].y - ny * r;
	}

	if (state.frozenPath !== null) {
		ctx.fill(state.frozenPath);

		if (tailCount >= 2) {
			ctx.beginPath();
			ctx.moveTo(tailLeftX[0], tailLeftY[0]);
			for (let j = 1; j < tailCount; j++) {
				ctx.lineTo(tailLeftX[j], tailLeftY[j]);
			}
			for (let j = tailCount - 1; j >= 0; j--) {
				ctx.lineTo(tailRightX[j], tailRightY[j]);
			}
			ctx.closePath();
			ctx.fill();
		}

		const endSample = tailSamples[tailCount - 1];
		ctx.beginPath();
		ctx.arc(endSample.x, endSample.y, endSample.r, 0, Math.PI * 2);
		ctx.fill();
		return;
	}

	// Fallback when Path2D is unavailable: reuse frozen vertices + tail vertices
	const tailOffset = frozenNormalCount - overlapStart;
	ctx.beginPath();
	ctx.moveTo(state.frozenLeftX[0], state.frozenLeftY[0]);
	for (let k = 1; k < frozenNormalCount; k++) {
		ctx.lineTo(state.frozenLeftX[k], state.frozenLeftY[k]);
	}
	for (let j = tailOffset; j < tailCount; j++) {
		ctx.lineTo(tailLeftX[j], tailLeftY[j]);
	}
	for (let j = tailCount - 1; j >= tailOffset; j--) {
		ctx.lineTo(tailRightX[j], tailRightY[j]);
	}
	for (let k = frozenNormalCount - 1; k >= 0; k--) {
		ctx.lineTo(state.frozenRightX[k], state.frozenRightY[k]);
	}
	ctx.closePath();
	ctx.fill();

	const first = state.frozenSamples[0];
	ctx.beginPath();
	ctx.arc(first.x, first.y, first.r, 0, Math.PI * 2);
	ctx.fill();

	const endSample = tailSamples[tailCount - 1];
	ctx.beginPath();
	ctx.arc(endSample.x, endSample.y, endSample.r, 0, Math.PI * 2);
	ctx.fill();
}

export function drawStroke(
	ctx: CanvasRenderingContext2D,
	stroke: Stroke,
	colorOverride?: string,
	options?: DrawStrokeOptions
): void {
	const { points, baseWidth } = stroke;
	const color = colorOverride ?? stroke.color;
	if (points.length === 0) return;

	ctx.save();
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.strokeStyle = color;
	ctx.fillStyle = color;

	const uniformWidth = options?.uniformWidth;

	if (points.length === 1) {
		const pt = points[0];
		const radius =
			(uniformWidth !== undefined ? uniformWidth : strokeWidthForPressure(baseWidth, pt.pressure)) /
			2;
		ctx.beginPath();
		ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
		return;
	}

	if (points.length === 2) {
		const avgPressure = (points[0].pressure + points[1].pressure) / 2;
		ctx.beginPath();
		ctx.lineWidth =
			uniformWidth !== undefined ? uniformWidth : strokeWidthForPressure(baseWidth, avgPressure);
		ctx.moveTo(points[0].x, points[0].y);
		ctx.lineTo(points[1].x, points[1].y);
		ctx.stroke();
		ctx.restore();
		return;
	}

	if (uniformWidth !== undefined) {
		ctx.beginPath();
		ctx.lineWidth = uniformWidth;
		ctx.moveTo(points[0].x, points[0].y);
		for (let i = 1; i < points.length - 1; i++) {
			const curr = points[i];
			const next = points[i + 1];
			ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) / 2, (curr.y + next.y) / 2);
		}
		const last = points[points.length - 1];
		ctx.lineTo(last.x, last.y);
		ctx.stroke();
		ctx.restore();
		return;
	}

	if (options?.incremental) {
		drawIncrementalStroke(ctx, stroke);
		ctx.restore();
		return;
	}

	if (options?.skipCache) {
		const firstPressure = points[0].pressure;
		let uniformPressure = true;
		for (let i = 1; i < points.length; i++) {
			if (Math.abs(points[i].pressure - firstPressure) > 0.005) {
				uniformPressure = false;
				break;
			}
		}
		const radii = computePointRadii(points, baseWidth, uniformPressure);
		const samples = buildRibbonSamples(points, radii);
		drawVariableRibbon(ctx, samples);
		ctx.restore();
		return;
	}

	const firstPt = points[0];
	const lastPt = points[points.length - 1];
	let geom = strokeGeometryCache.get(stroke);
	if (
		!geom ||
		geom.pointCount !== points.length ||
		geom.baseWidth !== baseWidth ||
		geom.firstX !== firstPt.x ||
		geom.firstY !== firstPt.y ||
		geom.lastX !== lastPt.x ||
		geom.lastY !== lastPt.y
	) {
		geom = buildStrokeGeometry(points, baseWidth);
		strokeGeometryCache.set(stroke, geom);
	}

	drawCachedStrokeGeometry(ctx, geom);

	ctx.restore();
}

function rectsOverlapWithGap(a: Rect, b: Rect, gap: number): boolean {
	return (
		a.x < b.x + b.width + gap &&
		a.x + a.width + gap > b.x &&
		a.y < b.y + b.height + gap &&
		a.y + a.height + gap > b.y
	);
}

/**
 * Places a rectangle centered at `anchorCenter`, shifting down (and wrapping
 * into columns within `viewportBounds`) when it would overlap `existingRects`.
 */
export function placeTiledRect(
	anchorCenter: { x: number; y: number },
	width: number,
	height: number,
	existingRects: readonly Rect[],
	viewportBounds: Rect,
	gap = 24
): Rect {
	const startX = anchorCenter.x - width / 2;
	const startY = anchorCenter.y - height / 2;
	let candidate: Rect = { x: startX, y: startY, width, height };

	if (existingRects.length === 0) {
		return candidate;
	}

	const maxY = viewportBounds.y + viewportBounds.height - gap;
	const maxX = viewportBounds.x + viewportBounds.width - gap;
	const colTopY = Math.max(viewportBounds.y + gap, Math.min(startY, maxY - height));

	for (let step = 0; step < 48; step++) {
		const collider = existingRects.find((r) => rectsOverlapWithGap(candidate, r, gap));
		if (!collider) {
			return candidate;
		}

		const nextY = collider.y + collider.height + gap;
		if (nextY + height <= maxY) {
			candidate = { x: candidate.x, y: nextY, width, height };
			continue;
		}

		const nextX = collider.x + collider.width + gap;
		if (nextX + width <= maxX) {
			candidate = { x: nextX, y: colTopY, width, height };
			continue;
		}

		// Viewport is full: fall back to a diagonal cascade from the anchor
		const cascadeOffset = (step + 1) * gap;
		return {
			x: startX + cascadeOffset,
			y: startY + cascadeOffset,
			width,
			height
		};
	}

	return {
		x: startX + gap,
		y: startY + gap,
		width,
		height
	};
}

/**
 * Computes a camera that centers and fits all `rects` inside the viewport.
 */
export function fitCameraToRects(
	rects: readonly Rect[],
	viewportWidth: number,
	viewportHeight: number,
	padding = 64,
	minZoom = 0.2,
	maxZoom = 2
): Camera {
	if (rects.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
		return { x: 0, y: 0, zoom: 1 };
	}

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;

	for (const r of rects) {
		if (r.x < minX) minX = r.x;
		if (r.y < minY) minY = r.y;
		if (r.x + r.width > maxX) maxX = r.x + r.width;
		if (r.y + r.height > maxY) maxY = r.y + r.height;
	}

	const contentW = Math.max(1, maxX - minX);
	const contentH = Math.max(1, maxY - minY);
	const usableW = Math.max(1, viewportWidth - padding * 2);
	const usableH = Math.max(1, viewportHeight - padding * 2);
	const zoom = Math.min(
		maxZoom,
		Math.max(minZoom, Math.min(usableW / contentW, usableH / contentH))
	);

	const centerX = minX + contentW / 2;
	const centerY = minY + contentH / 2;

	return {
		x: centerX - viewportWidth / (2 * zoom),
		y: centerY - viewportHeight / (2 * zoom),
		zoom
	};
}
