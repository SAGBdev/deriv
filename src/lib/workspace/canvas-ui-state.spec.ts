import { describe, expect, it } from 'vitest';
import { MAX_CAMERA_ZOOM, MIN_CAMERA_ZOOM } from './canvas-camera-controller.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';

describe('CanvasUiState', () => {
	it('enforces selection invariants by always clearing selectedLinkId on capture or image selection', () => {
		const ui = new CanvasUiState();

		ui.selectLink('link-1');
		expect(ui.selectedLinkId).toBe('link-1');
		expect(ui.hasSelection).toBe(true);

		ui.selectSingleCapture('g1');
		expect(ui.selectedCaptureIds).toEqual(['g1']);
		expect(ui.selectedImageIds).toEqual([]);
		expect(ui.selectedLinkId).toBeNull();

		ui.selectLink('link-2');
		ui.selectSingleImage('img-1');
		expect(ui.selectedImageIds).toEqual(['img-1']);
		expect(ui.selectedCaptureIds).toEqual([]);
		expect(ui.selectedLinkId).toBeNull();

		ui.selectLink('link-3');
		ui.selectCaptures(['g1', 'g2']);
		expect(ui.selectedCaptureIds).toEqual(['g1', 'g2']);
		expect(ui.selectedLinkId).toBeNull();

		ui.selectLink('link-4');
		ui.addCaptureToSelection('g3');
		expect(ui.selectedCaptureIds).toEqual(['g3']);
		expect(ui.selectedLinkId).toBeNull();

		ui.selectLink('link-5');
		ui.addImageToSelection('img-2');
		expect(ui.selectedImageIds).toEqual(['img-2']);
		expect(ui.selectedLinkId).toBeNull();

		ui.setSelection({ selectedCaptureIds: ['g1'], selectedImageIds: ['img-1'] });
		expect(ui.selectedLinkId).toBeNull();
	});

	it('clears both openChainId and zoomedChainId on closeChainOverlays and enforces move/link mutual exclusion', () => {
		const ui = new CanvasUiState();

		ui.toggleChainZoom('chain-1');
		expect(ui.openChainId).toBe('chain-1');
		expect(ui.zoomedChainId).toBe('chain-1');

		ui.closeChainOverlays();
		expect(ui.openChainId).toBeNull();
		expect(ui.zoomedChainId).toBeNull();

		ui.setMovingCaptureId('g1');
		expect(ui.movingCaptureId).toBe('g1');
		ui.setLinkingFromCaptureId('g2');
		expect(ui.movingCaptureId).toBeNull();
		expect(ui.linkingFromCaptureId).toBe('g2');
		ui.setMovingCaptureId('g3');
		expect(ui.linkingFromCaptureId).toBeNull();
		expect(ui.movingCaptureId).toBe('g3');
	});

	it('resets all transient UI state including hoveredCaptureId while preserving durable preferences', () => {
		const ui = new CanvasUiState();

		ui.setMode('erase');
		ui.setPenWidth(9);
		ui.setCamera({ x: 120, y: -40, zoom: 2 });
		ui.setChainFormat('markdown');
		ui.setViewportSize(1024, 768);

		ui.selectSingleCapture('g1');
		ui.setHoverTargets({ captureId: 'g1', imageId: 'img-1', linkId: 'l1' });
		ui.toggleChainZoom('chain-1');
		ui.setMovingCaptureId('g1');
		ui.setDraftCaptureRect({ x: 10, y: 20, width: 100, height: 80 });
		ui.setPanning(true);
		ui.setDragOver(true);

		expect(ui.hasHoverTarget).toBe(true);
		expect(ui.hasSelection).toBe(true);

		ui.resetTransientUiState();

		expect(ui.selectedCaptureIds).toEqual([]);
		expect(ui.selectedImageIds).toEqual([]);
		expect(ui.selectedLinkId).toBeNull();
		expect(ui.hoveredCaptureId).toBeNull();
		expect(ui.hoveredImageId).toBeNull();
		expect(ui.hoveredLinkId).toBeNull();
		expect(ui.hasHoverTarget).toBe(false);
		expect(ui.hasSelection).toBe(false);
		expect(ui.openChainId).toBeNull();
		expect(ui.zoomedChainId).toBeNull();
		expect(ui.movingCaptureId).toBeNull();
		expect(ui.linkingFromCaptureId).toBeNull();
		expect(ui.draftCaptureRect).toBeNull();
		expect(ui.isPanning).toBe(false);
		expect(ui.isDragOver).toBe(false);

		// Durable preferences & camera preserved
		expect(ui.mode).toBe('write');
		expect(ui.penWidth).toBe(9);
		expect(ui.camera).toEqual({ x: 120, y: -40, zoom: 2 });
		expect(ui.chainFormat).toBe('markdown');
		expect(ui.viewportWidth).toBe(1024);
		expect(ui.viewportHeight).toBe(768);
	});

	it('computes derived mode, selection sets, hover flag, and zoom limits reactively', () => {
		const ui = new CanvasUiState();

		expect(ui.effectiveMode).toBe('write');
		ui.setCtrlPressed(true);
		expect(ui.effectiveMode).toBe('select');
		ui.clearModifierKeys();
		expect(ui.effectiveMode).toBe('write');

		ui.setSelection({
			selectedCaptureIds: ['g1'],
			selectedImageIds: ['img-1'],
			selectedLinkId: 'l1'
		});
		expect(ui.selectedCaptureSet.has('g1')).toBe(true);
		expect(ui.selectedImageSet.has('img-1')).toBe(true);
		expect(ui.hasSelection).toBe(true);

		ui.setCamera({ x: 0, y: 0, zoom: MAX_CAMERA_ZOOM });
		expect(ui.zoomPercent).toBe(800);
		expect(ui.canZoomIn).toBe(false);
		expect(ui.canZoomOut).toBe(true);

		ui.setCamera({ x: 0, y: 0, zoom: MIN_CAMERA_ZOOM });
		expect(ui.zoomPercent).toBe(10);
		expect(ui.canZoomIn).toBe(true);
		expect(ui.canZoomOut).toBe(false);
	});

	it('manages capture popover open, single zoomed, copied, and prune invariants', () => {
		const ui = new CanvasUiState();

		ui.toggleCaptureZoom('c1');
		expect(ui.openCaptureSet.has('c1')).toBe(true);
		expect(ui.zoomedCaptureId).toBe('c1');

		// Zooming another capture keeps both open and moves single zoom slot
		ui.toggleCaptureZoom('c2');
		expect(ui.openCaptureSet.has('c1')).toBe(true);
		expect(ui.openCaptureSet.has('c2')).toBe(true);
		expect(ui.zoomedCaptureId).toBe('c2');

		// Closing the zoomed capture clears zoom
		ui.toggleCapturePopover('c2');
		expect(ui.openCaptureSet.has('c2')).toBe(false);
		expect(ui.zoomedCaptureId).toBeNull();

		ui.setCopiedCaptureId('c1');
		ui.pruneCaptureOverlays(new Set(['c3']));
		expect(ui.openCaptureSet.size).toBe(0);
		expect(ui.zoomedCaptureId).toBeNull();
		expect(ui.copiedCaptureId).toBeNull();

		ui.openCaptures(['c1', 'c2']);
		ui.toggleCaptureZoom('c1');
		ui.setCopiedCaptureId('c1');
		ui.resetTransientUiState();
		expect(ui.openCaptureSet.size).toBe(0);
		expect(ui.zoomedCaptureId).toBeNull();
		expect(ui.copiedCaptureId).toBeNull();
	});
});
