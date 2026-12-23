import { describe, expect, it, vi } from 'vitest';
import {
	CanvasCameraController,
	MAX_CAMERA_ZOOM,
	MIN_CAMERA_ZOOM
} from './canvas-camera-controller.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';
import type { CaptureGroup } from './types.ts';

function makeGroup(id: string, x: number, y: number): CaptureGroup {
	return {
		id,
		rect: { x, y, width: 100, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: 'x',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
}

function createHarness() {
	const doc = new CanvasDocumentState();
	const state = new CanvasUiState();
	const scheduleRender = vi.fn();
	const schedulePersist = vi.fn();
	const announce = vi.fn();
	const fitRects = vi.fn(() => ({ x: 10, y: 20, zoom: 1.5 }));

	const cameraController = new CanvasCameraController({
		doc,
		state,
		viewport: {
			hasCanvas: () => true,
			getCanvasRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
			fitRects,
			scheduleRender
		},
		persistence: { schedulePersist },
		announce
	});

	return {
		doc,
		state,
		cameraController,
		spies: { scheduleRender, schedulePersist, announce, fitRects }
	};
}

describe('CanvasCameraController', () => {
	it('pans scaled by current zoom and persists camera slice', () => {
		const { state, cameraController, spies } = createHarness();
		state.setCamera({ x: 10, y: 20, zoom: 2 });

		cameraController.panBy(40, -20);

		expect(state.camera).toEqual({ x: 30, y: 10, zoom: 2 });
		expect(spies.scheduleRender).toHaveBeenCalledTimes(1);
		expect(spies.schedulePersist).toHaveBeenCalledWith('camera');
	});

	it('zooms around viewport center clamped between min and max zoom and debounces announcements', () => {
		vi.useFakeTimers();
		try {
			const { state, cameraController, spies } = createHarness();

			cameraController.zoomIn();
			expect(state.camera.zoom).toBeCloseTo(1.25, 5);
			cameraController.zoomOut();
			expect(state.camera.zoom).toBeCloseTo(1, 5);
			expect(spies.announce).not.toHaveBeenCalled();

			vi.advanceTimersByTime(150);
			expect(spies.announce).toHaveBeenCalledTimes(1);
			expect(spies.announce).toHaveBeenLastCalledWith('Zoom 100%.');

			for (let i = 0; i < 20; i++) cameraController.zoomIn();
			expect(state.camera.zoom).toBe(MAX_CAMERA_ZOOM);
			vi.advanceTimersByTime(150);
			expect(spies.announce).toHaveBeenLastCalledWith('Zoom at 800% limit.');

			for (let i = 0; i < 40; i++) cameraController.zoomOut();
			expect(state.camera.zoom).toBe(MIN_CAMERA_ZOOM);
			vi.advanceTimersByTime(150);
			expect(spies.announce).toHaveBeenLastCalledWith('Zoom at 10% limit.');

			// Dispose cancels pending zoom announcement
			spies.announce.mockClear();
			cameraController.zoomIn();
			cameraController.dispose();
			vi.advanceTimersByTime(200);
			expect(spies.announce).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});

	it('zooms at pointer coordinates on wheel events', () => {
		const { state, cameraController, spies } = createHarness();
		const preventDefault = vi.fn();
		const wheelEvent = {
			clientX: 200,
			clientY: 150,
			deltaY: -120,
			preventDefault
		} as unknown as WheelEvent;

		cameraController.handleWheel(wheelEvent);

		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(state.camera.zoom).toBeGreaterThan(1);
		expect(spies.schedulePersist).toHaveBeenCalledWith('camera');
	});

	it('focuses captures and chains and resets view when fitting empty content', () => {
		const { doc, state, cameraController, spies } = createHarness();

		cameraController.fitAllContent();
		expect(state.camera).toEqual({ x: 0, y: 0, zoom: 1 });
		expect(spies.announce).toHaveBeenCalledWith('Canvas view reset to 100%.');

		const g1 = makeGroup('g1', 0, 0);
		const g2 = makeGroup('g2', 200, 0);
		doc.captureGroups = [g1, g2];
		doc.createLink('g1', 'g2', '');

		cameraController.focusCapture('g1');
		expect(state.selectedCaptureIds).toEqual(['g1']);
		expect(state.openChainId).toBeNull();
		expect(g1.open).toBe(true);
		expect(state.camera).toEqual({ x: 10, y: 20, zoom: 1.5 });

		const chainId = doc.chains[0].id;
		cameraController.focusChain(chainId);
		expect(state.openChainId).toBe(chainId);
		expect(state.selectedCaptureIds).toEqual(['g1', 'g2']);
	});

	it('clears openChainId, zoomedChainId, and selectedLinkId when focusing a capture', () => {
		const { doc, state, cameraController } = createHarness();
		const g1 = makeGroup('g1', 0, 0);
		const g2 = makeGroup('g2', 200, 0);
		doc.captureGroups = [g1, g2];
		expect(doc.createLink('g1', 'g2', '')).not.toBeNull();
		const chainId = doc.chains[0].id;
		const linkId = doc.links[0].id;

		state.toggleChainZoom(chainId);
		state.selectLink(linkId);
		expect(state.openChainId).toBe(chainId);
		expect(state.zoomedChainId).toBe(chainId);
		expect(state.selectedLinkId).toBe(linkId);

		cameraController.focusCapture('g1');

		expect(state.selectedCaptureIds).toEqual(['g1']);
		expect(state.openChainId).toBeNull();
		expect(state.zoomedChainId).toBeNull();
		expect(state.selectedLinkId).toBeNull();
		expect(g1.open).toBe(true);
	});
});
