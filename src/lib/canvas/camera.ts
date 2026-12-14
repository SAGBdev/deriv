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

function strokeWidthForPressure(baseWidth: number, pressure: number): number {
	const clamped = Math.min(1, Math.max(0.05, pressure));
	return baseWidth * (0.4 + 0.9 * clamped);
}

export function drawStroke(
	ctx: CanvasRenderingContext2D,
	stroke: Stroke,
	colorOverride?: string
): void {
	const { points, baseWidth } = stroke;
	const color = colorOverride ?? stroke.color;
	if (points.length === 0) return;

	ctx.save();
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	ctx.strokeStyle = color;
	ctx.fillStyle = color;

	if (points.length === 1) {
		const pt = points[0];
		const radius = strokeWidthForPressure(baseWidth, pt.pressure) / 2;
		ctx.beginPath();
		ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
		return;
	}

	if (points.length === 2) {
		const avgPressure = (points[0].pressure + points[1].pressure) / 2;
		ctx.beginPath();
		ctx.lineWidth = strokeWidthForPressure(baseWidth, avgPressure);
		ctx.moveTo(points[0].x, points[0].y);
		ctx.lineTo(points[1].x, points[1].y);
		ctx.stroke();
		ctx.restore();
		return;
	}

	const firstPressure = points[0].pressure;
	let uniformPressure = true;
	for (let i = 1; i < points.length; i++) {
		if (Math.abs(points[i].pressure - firstPressure) > 0.005) {
			uniformPressure = false;
			break;
		}
	}

	if (uniformPressure) {
		ctx.beginPath();
		ctx.lineWidth = strokeWidthForPressure(baseWidth, firstPressure);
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

	let prevMidX = points[0].x;
	let prevMidY = points[0].y;
	for (let i = 1; i < points.length - 1; i++) {
		const curr = points[i];
		const next = points[i + 1];
		const midX = (curr.x + next.x) / 2;
		const midY = (curr.y + next.y) / 2;

		ctx.beginPath();
		ctx.lineWidth = strokeWidthForPressure(baseWidth, curr.pressure);
		ctx.moveTo(prevMidX, prevMidY);
		ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
		ctx.stroke();

		prevMidX = midX;
		prevMidY = midY;
	}

	const last = points[points.length - 1];
	ctx.beginPath();
	ctx.lineWidth = strokeWidthForPressure(baseWidth, last.pressure);
	ctx.moveTo(prevMidX, prevMidY);
	ctx.lineTo(last.x, last.y);
	ctx.stroke();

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
