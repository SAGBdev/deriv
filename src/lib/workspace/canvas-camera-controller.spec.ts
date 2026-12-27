import { describe, expect, it, vi } from 'vitest';
import { MAX_CAMERA_ZOOM, MIN_CAMERA_ZOOM } from '#lib/canvas/camera.ts';
import {
	clearZoomAnnounceTimer,
	fitAllContent,
	focusCapture,
	handleWheel,
	panBy,
	zoomIn,
	zoomOut,
	type CameraZoomTimer
} from './canvas-camera-controller.ts';
import { createMockWorkspaceRuntime, createTestCaptureGroup } from './test-helpers.ts';

function createHarness() {
	const base = createMockWorkspaceRuntime();
	const timer: CameraZoomTimer = { id: null };
	return { ...base, timer };
}

describe('canvas-camera-controller', () => {
	it('pans scaled by current zoom and schedules persistence', () => {
		const { runtime, state, spies } = createHarness();
		state.setCamera({ x: 10, y: 20, zoom: 2 });

		panBy(runtime, 40, -20);

		expect(state.camera).toEqual({ x: 30, y: 10, zoom: 2 });
		expect(spies.scheduleRender).toHaveBeenCalledTimes(1);
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);
	});

	it('zooms around viewport center clamped between min and max zoom and debounces announcements', () => {
		vi.useFakeTimers();
		try {
			const { runtime, state, timer, spies } = createHarness();

			zoomIn(runtime, timer);
			expect(state.camera.zoom).toBeCloseTo(1.25, 5);
			zoomOut(runtime, timer);
			expect(state.camera.zoom).toBeCloseTo(1, 5);
			expect(spies.announce).not.toHaveBeenCalled();

			vi.advanceTimersByTime(150);
			expect(spies.announce).toHaveBeenCalledTimes(1);
			expect(spies.announce).toHaveBeenLastCalledWith('Zoom 100%.');

			for (let i = 0; i < 20; i++) zoomIn(runtime, timer);
			expect(state.camera.zoom).toBe(MAX_CAMERA_ZOOM);
			vi.advanceTimersByTime(150);
			expect(spies.announce).toHaveBeenLastCalledWith('Zoom at 800% limit.');

			for (let i = 0; i < 40; i++) zoomOut(runtime, timer);
			expect(state.camera.zoom).toBe(MIN_CAMERA_ZOOM);
			vi.advanceTimersByTime(150);
			expect(spies.announce).toHaveBeenLastCalledWith('Zoom at 10% limit.');

			// Clearing timer cancels pending zoom announcement
			spies.announce.mockClear();
			zoomIn(runtime, timer);
			clearZoomAnnounceTimer(timer);
			vi.advanceTimersByTime(200);
			expect(spies.announce).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});

	it('zooms at pointer coordinates on wheel events', () => {
		const { runtime, state, spies } = createHarness();
		const preventDefault = vi.fn();
		const wheelEvent = {
			clientX: 200,
			clientY: 150,
			deltaY: -120,
			preventDefault
		} as unknown as WheelEvent;

		handleWheel(runtime, wheelEvent);

		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(state.camera.zoom).toBeGreaterThan(1);
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);
	});

	it('focuses captures and resets view when fitting empty content', () => {
		const { runtime, doc, state, timer, spies } = createHarness();

		fitAllContent(runtime, timer);
		expect(state.camera).toEqual({ x: 0, y: 0, zoom: 1 });
		expect(spies.announce).toHaveBeenCalledWith('Canvas view reset to 100%.');

		const g1 = createTestCaptureGroup('g1', 0, 0);
		doc.addCaptureGroup(g1);
		state.setHiddenCaptureIds(['g1']);

		focusCapture(runtime, 'g1');
		expect(state.selectedCaptureIds).toEqual(['g1']);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.getHiddenCaptureIds()).toEqual([]);
		expect(state.camera).toEqual({ x: 10, y: 20, zoom: 1.5 });
	});
});
