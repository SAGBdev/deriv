import type { Camera, Rect } from './types';

export const MIN_CAMERA_ZOOM = 0.1;
export const MAX_CAMERA_ZOOM = 8;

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
	minZoom = MIN_CAMERA_ZOOM,
	maxZoom = MAX_CAMERA_ZOOM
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
