import { describe, expect, it, vi } from 'vitest';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasSelectionModes } from './canvas-selection-modes.ts';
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
		isRecognizing: false
	};
}

function createHarness() {
	const doc = new CanvasDocumentState();
	const state = new CanvasUiState();
	const scheduleRender = vi.fn();
	const schedulePersist = vi.fn();
	const announce = vi.fn();

	const modes = new CanvasSelectionModes({
		doc,
		state,
		viewport: { scheduleRender },
		persistence: { schedulePersist },
		announce
	});

	return {
		doc,
		state,
		modes,
		spies: { scheduleRender, schedulePersist, announce }
	};
}

describe('CanvasSelectionModes', () => {
	it('toggles move mode and link picker mutually exclusively', () => {
		const { doc, state, modes, spies } = createHarness();
		doc.captureGroups = [makeGroup('g1', 0, 0), makeGroup('g2', 200, 0)];

		modes.toggleMoveMode('g1');
		expect(state.movingCaptureId).toBe('g1');
		expect(state.selectedCaptureIds).toEqual(['g1']);

		modes.toggleLinkPicker('g1');
		expect(state.movingCaptureId).toBeNull();
		expect(state.linkingFromCaptureId).toBe('g1');
		expect(spies.announce).toHaveBeenLastCalledWith(
			'Link mode active. 1 target capture available. Choose a target or click a capture on the canvas.'
		);

		modes.toggleLinkPicker('g1');
		expect(state.linkingFromCaptureId).toBeNull();
	});

	it('creates links once and returns false without side effects on duplicate links', () => {
		const { doc, state, modes, spies } = createHarness();
		doc.captureGroups = [makeGroup('g1', 0, 0), makeGroup('g2', 200, 0)];

		expect(modes.createLink('g1', 'g2')).toBe(true);
		expect(doc.links).toHaveLength(1);
		expect(state.openChainId).not.toBeNull();

		const existingLinkId = doc.links[0].id;
		state.selectLink(existingLinkId);
		state.setLinkingFromCaptureId('g1');
		spies.scheduleRender.mockClear();
		spies.schedulePersist.mockClear();
		spies.announce.mockClear();

		expect(modes.completeLinkSelection('g2')).toBe(false);
		expect(doc.links).toHaveLength(1);
		expect(state.selectedLinkId).toBe(existingLinkId);
		expect(spies.scheduleRender).not.toHaveBeenCalled();
		expect(spies.schedulePersist).not.toHaveBeenCalled();
		expect(spies.announce).not.toHaveBeenCalled();
	});

	it('follows exact Escape cascade for chain zoom, chain popover, capture popovers, restore, and selection clear', () => {
		const { doc, state, modes } = createHarness();
		const g1 = makeGroup('g1', 0, 0);
		const g2 = makeGroup('g2', 200, 0);
		state.openCapture('g1');
		doc.captureGroups = [g1, g2];

		state.openChain('chain-1');
		state.toggleChainZoom('chain-1');

		// 1. Exit zoomed chain
		modes.handleEscapeOverlayOrSelection();
		expect(state.zoomedChainId).toBeNull();
		expect(state.openChainId).toBe('chain-1');

		// 2. Close open chain popover
		modes.handleEscapeOverlayOrSelection();
		expect(state.openChainId).toBeNull();

		// 3. Hide open capture popovers and remember hiddenCaptureIds
		modes.handleEscapeOverlayOrSelection();
		expect(state.openCaptureSet.has('g1')).toBe(false);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 4. Restore previously hidden capture popovers
		modes.handleEscapeOverlayOrSelection();
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 5. Clear hidden IDs and close all, then Escape opens all when captureGroups exist
		modes.clearHiddenCaptureIds();
		state.closeCapturePopovers('g1');
		modes.handleEscapeOverlayOrSelection();
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(true);

		// 6. With no capture groups, Escape clears selection
		doc.captureGroups = [];
		state.selectSingleImage('img-1');
		modes.handleEscapeOverlayOrSelection();
		expect(state.selectedImageIds).toEqual([]);
	});

	it('prunes stale active modes and clears UI selection state', () => {
		const { doc, state, modes } = createHarness();
		state.setMovingCaptureId('missing');
		state.selectLink('missing-link');
		state.toggleChainZoom('missing-chain');

		modes.pruneActiveModes();
		expect(state.movingCaptureId).toBeNull();
		expect(state.selectedLinkId).toBeNull();
		expect(state.openChainId).toBeNull();
		expect(state.zoomedChainId).toBeNull();

		state.setLinkingFromCaptureId('missing');
		modes.pruneActiveModes();
		expect(state.linkingFromCaptureId).toBeNull();

		state.selectCaptures(['g1']);
		state.addImageToSelection('img1');
		state.setDraftCaptureRect({ x: 0, y: 0, width: 50, height: 50 });
		doc.captureGroups = [];
		modes.clearUiSelectionState();
		expect(state.selectedCaptureIds).toEqual([]);
		expect(state.selectedImageIds).toEqual([]);
		expect(state.draftCaptureRect).toBeNull();
	});

	it('clears hoveredCaptureId and all other transient UI fields via clearUiSelectionState()', () => {
		const { state, modes } = createHarness();
		state.setSelection({
			selectedCaptureIds: ['g1'],
			selectedImageIds: ['img1'],
			selectedLinkId: 'link-1'
		});
		state.setHoverTargets({
			captureId: 'g1',
			imageId: 'img1',
			linkId: 'link-1'
		});
		state.toggleChainZoom('chain-1');
		state.setMovingCaptureId('g1');
		state.setDraftCaptureRect({ x: 10, y: 20, width: 100, height: 80 });
		state.setPanning(true);
		state.setDragOver(true);

		expect(state.hoveredCaptureId).toBe('g1');
		expect(state.hasHoverTarget).toBe(true);

		modes.clearUiSelectionState();

		expect(state.selectedCaptureIds).toEqual([]);
		expect(state.selectedImageIds).toEqual([]);
		expect(state.selectedLinkId).toBeNull();
		expect(state.hoveredCaptureId).toBeNull();
		expect(state.hoveredImageId).toBeNull();
		expect(state.hoveredLinkId).toBeNull();
		expect(state.hasHoverTarget).toBe(false);
		expect(state.openChainId).toBeNull();
		expect(state.zoomedChainId).toBeNull();
		expect(state.movingCaptureId).toBeNull();
		expect(state.linkingFromCaptureId).toBeNull();
		expect(state.draftCaptureRect).toBeNull();
		expect(state.isPanning).toBe(false);
		expect(state.isDragOver).toBe(false);
	});

	it('preserves multi-selected captures while clearing images and links in selectCapture', () => {
		const { doc, state, modes } = createHarness();
		doc.captureGroups = [makeGroup('g1', 0, 0), makeGroup('g2', 200, 0)];
		state.setSelection({
			selectedCaptureIds: ['g1', 'g2'],
			selectedImageIds: ['img-1'],
			selectedLinkId: 'link-1'
		});

		modes.selectCapture('g1');

		expect(state.selectedCaptureIds).toEqual(['g1', 'g2']);
		expect(state.selectedImageIds).toEqual([]);
		expect(state.selectedLinkId).toBeNull();
	});
});
