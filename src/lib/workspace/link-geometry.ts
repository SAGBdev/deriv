import { distToSegmentSquared } from '#lib/canvas/geometry.ts';
import type { Rect } from '#lib/canvas/types.ts';

export interface Point2D {
	x: number;
	y: number;
}

export interface LinkCurveGeometry {
	start: Point2D;
	control: Point2D;
	end: Point2D;
}

/**
 * Clips a ray from the center of `rect` toward `target` onto `rect`'s perimeter
 * with optional outward padding.
 */
export function clipRayToRectEdge(rect: Rect, target: Point2D, padding = 4): Point2D {
	const cx = rect.x + rect.width / 2;
	const cy = rect.y + rect.height / 2;
	const dx = target.x - cx;
	const dy = target.y - cy;

	if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
		return { x: cx, y: cy };
	}

	const hw = rect.width / 2 + padding;
	const hh = rect.height / 2 + padding;

	const tx = Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity;
	const ty = Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity;
	const t = Math.min(tx, ty);

	return {
		x: cx + dx * t,
		y: cy + dy * t
	};
}

/**
 * Computes a gently curved quadratic Bézier arrow between two capture rects.
 */
export function computeLinkCurve(fromRect: Rect, toRect: Rect, edgePadding = 5): LinkCurveGeometry {
	const fromCenter: Point2D = {
		x: fromRect.x + fromRect.width / 2,
		y: fromRect.y + fromRect.height / 2
	};
	const toCenter: Point2D = {
		x: toRect.x + toRect.width / 2,
		y: toRect.y + toRect.height / 2
	};

	const start = clipRayToRectEdge(fromRect, toCenter, edgePadding);
	const end = clipRayToRectEdge(toRect, fromCenter, edgePadding);

	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const dist = Math.hypot(dx, dy);
	const midX = (start.x + end.x) / 2;
	const midY = (start.y + end.y) / 2;

	if (dist < 1) {
		return { start, control: { x: midX, y: midY }, end };
	}

	// Subtle perpendicular bend so arrows read cleanly and avoid straight-line overlap
	const bend = Math.min(28, dist * 0.14);
	const nx = -dy / dist;
	const ny = dx / dist;

	return {
		start,
		control: {
			x: midX + nx * bend,
			y: midY + ny * bend
		},
		end
	};
}

export function evalQuadraticBezier(curve: LinkCurveGeometry, t: number): Point2D {
	const mt = 1 - t;
	return {
		x: mt * mt * curve.start.x + 2 * mt * t * curve.control.x + t * t * curve.end.x,
		y: mt * mt * curve.start.y + 2 * mt * t * curve.control.y + t * t * curve.end.y
	};
}

export function isPointWithinCurveBounds(
	px: number,
	py: number,
	curve: LinkCurveGeometry,
	margin: number
): boolean {
	const minX = Math.min(curve.start.x, curve.control.x, curve.end.x) - margin;
	const maxX = Math.max(curve.start.x, curve.control.x, curve.end.x) + margin;
	if (px < minX || px > maxX) return false;
	const minY = Math.min(curve.start.y, curve.control.y, curve.end.y) - margin;
	const maxY = Math.max(curve.start.y, curve.control.y, curve.end.y) + margin;
	return py >= minY && py <= maxY;
}

export function distanceToLinkCurve(px: number, py: number, curve: LinkCurveGeometry): number {
	const steps = 16;
	let minDist = Infinity;
	let prev = curve.start;
	for (let i = 1; i <= steps; i++) {
		const next = evalQuadraticBezier(curve, i / steps);
		const d = Math.sqrt(distToSegmentSquared(px, py, prev.x, prev.y, next.x, next.y));
		if (d < minDist) minDist = d;
		prev = next;
	}
	return minDist;
}
