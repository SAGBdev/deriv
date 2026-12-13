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
