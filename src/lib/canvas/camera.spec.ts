import { describe, expect, it } from 'vitest';
import { fitCameraToRects, screenToWorld, worldToScreen, zoomAtPoint } from './camera';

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
