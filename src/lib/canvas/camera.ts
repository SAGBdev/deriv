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

function strokeWidthForPressure(baseWidth: number, pressure: number): number {
	const clamped = Math.min(1, Math.max(0.05, pressure));
	return baseWidth * (0.4 + 0.9 * clamped);
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
	const { points, color, baseWidth } = stroke;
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

	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1];
		const curr = points[i];
		const avgPressure = (prev.pressure + curr.pressure) / 2;

		ctx.beginPath();
		ctx.lineWidth = strokeWidthForPressure(baseWidth, avgPressure);
		ctx.moveTo(prev.x, prev.y);
		ctx.lineTo(curr.x, curr.y);
		ctx.stroke();
	}

	ctx.restore();
}
