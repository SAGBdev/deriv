import { describe, expect, it } from 'vitest';
import {
	computeLinkCurve,
	distanceToLinkCurve,
	isPointWithinCurveBounds
} from './link-geometry.ts';

describe('link curve geometry', () => {
	it('computes edge-anchored curves and accurate hit distances', () => {
		const from = { x: 0, y: 0, width: 100, height: 60 };
		const to = { x: 240, y: 0, width: 100, height: 60 };
		const curve = computeLinkCurve(from, to, 4);

		expect(curve.start.x).toBeGreaterThanOrEqual(100);
		expect(curve.end.x).toBeLessThanOrEqual(240);
		expect(distanceToLinkCurve(curve.start.x, curve.start.y, curve)).toBeLessThan(0.5);
		expect(distanceToLinkCurve(170, 500, curve)).toBeGreaterThan(400);
	});

	it('returns exact Euclidean distance on degenerate near-zero link curves', () => {
		const degenerate = {
			start: { x: 10, y: 20 },
			control: { x: 10, y: 20 },
			end: { x: 10 + 1e-6, y: 20 }
		};
		expect(distanceToLinkCurve(13, 24, degenerate)).toBeCloseTo(5, 5);
		expect(distanceToLinkCurve(13, 24, { ...degenerate, end: { x: 10, y: 20 } })).toBeCloseTo(5, 6);
	});

	it('prunes distant points via isPointWithinCurveBounds without missing bowed curve hits', () => {
		const from = { x: 0, y: 0, width: 100, height: 60 };
		const to = { x: 240, y: 0, width: 100, height: 60 };
		const curve = computeLinkCurve(from, to, 4);

		// Control point bows outward; point at control must be inside bounds
		expect(isPointWithinCurveBounds(curve.control.x, curve.control.y, curve, 10)).toBe(true);
		// Midpoint of curve is inside bounds
		expect(isPointWithinCurveBounds(curve.start.x, curve.start.y, curve, 10)).toBe(true);
		// Distant point is pruned
		expect(isPointWithinCurveBounds(170, 500, curve, 10)).toBe(false);
	});
});
