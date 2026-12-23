import { describe, expect, it } from 'vitest';
import {
	completeLinkSelection,
	createLink,
	handleEscapeOverlayOrSelection,
	pruneActiveModes,
	exitMoveMode,
	selectCapture,
	selectImage,
	toggleImageMoveMode,
	toggleLinkPicker,
	toggleMoveMode
} from './canvas-selection-modes.ts';
import {
	createMockWorkspaceRuntime,
	createTestCaptureGroup,
	createTestImage
} from './test-helpers.ts';

describe('canvas-selection-modes', () => {
	it('toggles move mode and link picker mutually exclusively', () => {
		const { runtime, doc, state, spies } = createMockWorkspaceRuntime();
		doc.captureGroups = [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)];

		toggleMoveMode(runtime, 'g1');
		expect(state.movingCaptureId).toBe('g1');
		expect(state.selectedCaptureIds).toEqual(['g1']);

		toggleLinkPicker(runtime, 'g1');
		expect(state.movingCaptureId).toBeNull();
		expect(state.linkingFromCaptureId).toBe('g1');
		expect(spies.announce).toHaveBeenLastCalledWith(
			'Link mode active. 1 target capture available. Choose a target or click a capture on the canvas.'
		);

		toggleLinkPicker(runtime, 'g1');
		expect(state.linkingFromCaptureId).toBeNull();
	});

	it('creates links once and returns false without side effects on duplicate links', () => {
		const { runtime, doc, state, spies } = createMockWorkspaceRuntime();
		doc.captureGroups = [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)];

		expect(createLink(runtime, 'g1', 'g2')).toBe(true);
		expect(doc.links).toHaveLength(1);
		expect(state.openChainId).not.toBeNull();

		const existingLinkId = doc.links[0].id;
		state.selectLink(existingLinkId);
		state.setLinkingFromCaptureId('g1');
		spies.scheduleRender.mockClear();
		spies.schedulePersist.mockClear();
		spies.announce.mockClear();

		expect(completeLinkSelection(runtime, 'g2')).toBe(false);
		expect(doc.links).toHaveLength(1);
		expect(state.selectedLinkId).toBe(existingLinkId);
		expect(spies.scheduleRender).not.toHaveBeenCalled();
		expect(spies.schedulePersist).not.toHaveBeenCalled();
		expect(spies.announce).not.toHaveBeenCalled();
	});

	it('follows exact Escape cascade for chain zoom, chain popover, capture popovers, restore, and selection clear', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		const g1 = createTestCaptureGroup('g1', 0, 0);
		const g2 = createTestCaptureGroup('g2', 200, 0);
		state.openCapture('g1');
		doc.captureGroups = [g1, g2];

		state.openChain('chain-1');
		state.toggleChainZoom('chain-1');

		// 1. Exit zoomed chain
		handleEscapeOverlayOrSelection(runtime);
		expect(state.zoomedChainId).toBeNull();
		expect(state.openChainId).toBe('chain-1');

		// 2. Close open chain popover
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openChainId).toBeNull();

		// 3. Hide open capture popovers and remember hiddenCaptureIds
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openCaptureSet.has('g1')).toBe(false);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 4. Restore previously hidden capture popovers
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 5. Clear hidden IDs and close all, then Escape opens all when captureGroups exist
		state.clearHiddenCaptureIds();
		state.closeCapturePopovers('g1');
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(true);

		// 6. With no capture groups, Escape clears selection
		doc.captureGroups = [];
		state.selectSingleImage('img-1');
		handleEscapeOverlayOrSelection(runtime);
		expect(state.selectedImageIds).toEqual([]);
	});

	it('prunes stale active modes and clears UI selection state', () => {
		const { runtime, state } = createMockWorkspaceRuntime();
		state.setMovingCaptureId('missing');
		state.selectLink('missing-link');
		state.toggleChainZoom('missing-chain');

		pruneActiveModes(runtime);
		expect(state.movingCaptureId).toBeNull();
		expect(state.selectedLinkId).toBeNull();
		expect(state.openChainId).toBeNull();
		expect(state.zoomedChainId).toBeNull();

		state.setLinkingFromCaptureId('missing');
		pruneActiveModes(runtime);
		expect(state.linkingFromCaptureId).toBeNull();
	});

	it('preserves multi-selected captures while clearing images and links in selectCapture', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		doc.captureGroups = [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)];
		state.setSelection({
			selectedCaptureIds: ['g1', 'g2'],
			selectedImageIds: ['img-1'],
			selectedLinkId: 'link-1'
		});

		selectCapture(runtime, 'g1');

		expect(state.selectedCaptureIds).toEqual(['g1', 'g2']);
		expect(state.selectedImageIds).toEqual([]);
		expect(state.selectedLinkId).toBeNull();

		// Deleted or unknown capture IDs must not be selected
		selectCapture(runtime, 'deleted-id');
		expect(state.selectedCaptureIds).toEqual(['g1', 'g2']);
	});

	it('selects images, toggles image move mode mutually exclusively, and prunes stale movingImageId', () => {
		const { runtime, doc, state, spies } = createMockWorkspaceRuntime();
		doc.captureGroups = [createTestCaptureGroup('g1', 0, 0)];
		doc.images = [createTestImage('img-1', 10, 20)];

		selectImage(runtime, 'img-1');
		expect(state.selectedImageIds).toEqual(['img-1']);
		expect(state.selectedCaptureIds).toEqual([]);

		toggleImageMoveMode(runtime, 'img-1');
		expect(state.movingImageId).toBe('img-1');
		expect(state.movingCaptureId).toBeNull();
		expect(spies.announce).toHaveBeenLastCalledWith(
			'Move mode active. Use arrow keys or directional buttons to move image. Press Enter or Escape to finish.'
		);

		toggleMoveMode(runtime, 'g1');
		expect(state.movingImageId).toBeNull();
		expect(state.movingCaptureId).toBe('g1');

		toggleImageMoveMode(runtime, 'img-1');
		expect(state.movingImageId).toBe('img-1');
		expect(state.movingCaptureId).toBeNull();

		exitMoveMode(runtime);
		expect(state.movingImageId).toBeNull();
		expect(spies.announce).toHaveBeenLastCalledWith('Exited move mode.');

		state.setMovingImageId('missing-img');
		pruneActiveModes(runtime);
		expect(state.movingImageId).toBeNull();
	});
});
