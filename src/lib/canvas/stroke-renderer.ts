import type { Point, Stroke } from './types';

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

interface RibbonEdges {
	leftX: Float64Array;
	leftY: Float64Array;
	rightX: Float64Array;
	rightY: Float64Array;
}

interface CachedStrokeGeometry extends RibbonEdges {
	pointCount: number;
	baseWidth: number;
	firstX: number;
	firstY: number;
	lastX: number;
	lastY: number;
	path: Path2D | null;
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

function hasUniformPressure(points: readonly Point[]): boolean {
	const firstPressure = points[0].pressure;
	for (let i = 1; i < points.length; i++) {
		if (Math.abs(points[i].pressure - firstPressure) > 0.005) {
			return false;
		}
	}
	return true;
}

function appendSampleIfMoved(samples: RibbonSample[], x: number, y: number, r: number): void {
	const last = samples[samples.length - 1];
	if (Math.hypot(x - last.x, y - last.y) > 0.01) {
		samples.push({ x, y, r });
	}
}

function appendQuadraticRibbonSamples(
	samples: RibbonSample[],
	prevX: number,
	prevY: number,
	prevR: number,
	currX: number,
	currY: number,
	midX: number,
	midY: number,
	midR: number
): void {
	for (let s = 1; s <= RIBBON_CURVE_STEPS; s++) {
		const t = s / RIBBON_CURVE_STEPS;
		const inv = 1 - t;
		const x = inv * inv * prevX + 2 * inv * t * currX + t * t * midX;
		const y = inv * inv * prevY + 2 * inv * t * currY + t * t * midY;
		const r = prevR + (midR - prevR) * t;
		appendSampleIfMoved(samples, x, y, r);
	}
}

function computeRibbonNormal(prev: RibbonSample, next: RibbonSample): [number, number] {
	const dx = next.x - prev.x;
	const dy = next.y - prev.y;
	const len = Math.hypot(dx, dy);
	return len > 1e-6 ? [-dy / len, dx / len] : [0, 1];
}

function computeRibbonEdges(
	samples: readonly RibbonSample[],
	prevBeforeStart?: RibbonSample
): RibbonEdges {
	const count = samples.length;
	const leftX = new Float64Array(count);
	const leftY = new Float64Array(count);
	const rightX = new Float64Array(count);
	const rightY = new Float64Array(count);

	for (let i = 0; i < count; i++) {
		const prev = i > 0 ? samples[i - 1] : (prevBeforeStart ?? samples[0]);
		const next = i < count - 1 ? samples[i + 1] : samples[i];
		const [nx, ny] = computeRibbonNormal(prev, next);
		const sample = samples[i];
		leftX[i] = sample.x + nx * sample.r;
		leftY[i] = sample.y + ny * sample.r;
		rightX[i] = sample.x - nx * sample.r;
		rightY[i] = sample.y - ny * sample.r;
	}

	return { leftX, leftY, rightX, rightY };
}

function traceRibbonPolygon(
	path: CanvasPath,
	leftX: ArrayLike<number>,
	leftY: ArrayLike<number>,
	rightX: ArrayLike<number>,
	rightY: ArrayLike<number>,
	start = 0,
	end = leftX.length
): void {
	path.moveTo(leftX[start], leftY[start]);
	for (let i = start + 1; i < end; i++) {
		path.lineTo(leftX[i], leftY[i]);
	}
	for (let i = end - 1; i >= start; i--) {
		path.lineTo(rightX[i], rightY[i]);
	}
	path.closePath();
}

function fillRibbonPolygon(
	ctx: CanvasRenderingContext2D,
	leftX: ArrayLike<number>,
	leftY: ArrayLike<number>,
	rightX: ArrayLike<number>,
	rightY: ArrayLike<number>
): void {
	ctx.beginPath();
	traceRibbonPolygon(ctx, leftX, leftY, rightX, rightY);
	ctx.fill();
}

function fillRoundCap(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
	ctx.beginPath();
	ctx.arc(x, y, r, 0, Math.PI * 2);
	ctx.fill();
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

		appendQuadraticRibbonSamples(samples, prevX, prevY, prevR, curr.x, curr.y, midX, midY, midR);

		prevX = midX;
		prevY = midY;
		prevR = midR;
	}

	const endPt = points[points.length - 1];
	appendSampleIfMoved(samples, endPt.x, endPt.y, radii[points.length - 1]);
	return samples;
}

function drawVariableRibbon(ctx: CanvasRenderingContext2D, samples: readonly RibbonSample[]): void {
	if (samples.length === 0) return;
	if (samples.length === 1) {
		fillRoundCap(ctx, samples[0].x, samples[0].y, samples[0].r);
		return;
	}

	const { leftX, leftY, rightX, rightY } = computeRibbonEdges(samples);
	fillRibbonPolygon(ctx, leftX, leftY, rightX, rightY);

	// Round start and end caps for seamless gel-pen ends
	const first = samples[0];
	fillRoundCap(ctx, first.x, first.y, first.r);

	const last = samples[samples.length - 1];
	fillRoundCap(ctx, last.x, last.y, last.r);
}

function buildStrokeGeometry(points: readonly Point[], baseWidth: number): CachedStrokeGeometry {
	const uniformPressure = hasUniformPressure(points);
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

	const { leftX, leftY, rightX, rightY } = computeRibbonEdges(samples);
	const first = samples[0];
	const last = samples[count - 1];

	let path: Path2D | null = null;
	if (typeof Path2D !== 'undefined') {
		path = new Path2D();
		traceRibbonPolygon(path, leftX, leftY, rightX, rightY);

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
		fillRoundCap(ctx, geom.startX, geom.startY, geom.startR);
		return;
	}

	if (geom.leftX.length === 0) return;

	fillRibbonPolygon(ctx, geom.leftX, geom.leftY, geom.rightX, geom.rightY);

	// Round start and end caps for seamless gel-pen ends
	fillRoundCap(ctx, geom.startX, geom.startY, geom.startR);
	fillRoundCap(ctx, geom.endX, geom.endY, geom.endR);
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

		appendQuadraticRibbonSamples(
			state.frozenSamples,
			state.prevMidX,
			state.prevMidY,
			state.prevMidR,
			curr.x,
			curr.y,
			midX,
			midY,
			midR
		);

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
			const [nx, ny] = computeRibbonNormal(prev, next);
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
			traceRibbonPolygon(
				state.frozenPath,
				state.frozenLeftX,
				state.frozenLeftY,
				state.frozenRightX,
				state.frozenRightY,
				stripStart,
				targetNormalCount
			);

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

		appendQuadraticRibbonSamples(
			tailSamples,
			prevX,
			prevY,
			prevR,
			curr.x,
			curr.y,
			midX,
			midY,
			midR
		);

		prevX = midX;
		prevY = midY;
		prevR = midR;
	}

	const endPt = points[n - 1];
	const endR = radiusForIncrementalPoint(state, points, n - 1, true, maxTaperLen);
	appendSampleIfMoved(tailSamples, endPt.x, endPt.y, endR);

	if (frozenNormalCount === 0) {
		drawVariableRibbon(ctx, tailSamples);
		return;
	}

	const tailCount = tailSamples.length;
	const prevBeforeTail = overlapStart > 0 ? state.frozenSamples[overlapStart - 1] : undefined;
	const {
		leftX: tailLeftX,
		leftY: tailLeftY,
		rightX: tailRightX,
		rightY: tailRightY
	} = computeRibbonEdges(tailSamples, prevBeforeTail);

	if (state.frozenPath !== null) {
		ctx.fill(state.frozenPath);

		if (tailCount >= 2) {
			fillRibbonPolygon(ctx, tailLeftX, tailLeftY, tailRightX, tailRightY);
		}

		const endSample = tailSamples[tailCount - 1];
		fillRoundCap(ctx, endSample.x, endSample.y, endSample.r);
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
	fillRoundCap(ctx, first.x, first.y, first.r);

	const endSample = tailSamples[tailCount - 1];
	fillRoundCap(ctx, endSample.x, endSample.y, endSample.r);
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
		fillRoundCap(ctx, pt.x, pt.y, radius);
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
		const radii = computePointRadii(points, baseWidth, hasUniformPressure(points));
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
