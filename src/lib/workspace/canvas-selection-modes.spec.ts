import { describe, expect, it } from 'vitest';
import {
	handleEscapeOverlayOrSelection,
	pruneActiveModes,
	exitMoveMode,
	selectCapture,
	selectImage,
	toggleImageMoveMode,
	toggleMoveMode
} from './canvas-selection-modes.ts';
import {
	createMockWorkspaceRuntime,
	createTestCaptureGroup,
	createTestImage
} from './test-helpers.ts';

describe('canvas-selection-modes', () => {
	it('toggles move mode on and off for an existing capture', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		doc.applyRestoredState({
			strokes: [],
			images: [],
			captureGroups: [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)]
		});

		toggleMoveMode(runtime, 'g1');
		expect(state.movingCaptureId).toBe('g1');
		expect(state.selectedCaptureIds).toEqual(['g1']);

		toggleMoveMode(runtime, 'g1');
		expect(state.movingCaptureId).toBeNull();
	});

	it('follows Escape cascade for capture popovers, restore, open-all, and selection clear', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		const g1 = createTestCaptureGroup('g1', 0, 0);
		const g2 = createTestCaptureGroup('g2', 200, 0);
		state.openCapture('g1');
		doc.applyRestoredState({ strokes: [], images: [], captureGroups: [g1, g2] });

		// 1. Hide open capture popovers and remember hiddenCaptureIds
		expect(handleEscapeOverlayOrSelection(runtime)).toBe(true);
		expect(state.openCaptureSet.has('g1')).toBe(false);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 2. Restore previously hidden capture popovers
		expect(handleEscapeOverlayOrSelection(runtime)).toBe(true);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 3. Clear hidden IDs and close all, then Escape opens all when captureGroups exist
		state.clearHiddenCaptureIds();
		state.closeCapturePopovers('g1');
		expect(handleEscapeOverlayOrSelection(runtime)).toBe(true);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(true);

		// 4. With no capture groups, Escape clears selection
		doc.clearDocument(true);
		state.selectSingleImage('img-1');
		expect(handleEscapeOverlayOrSelection(runtime)).toBe(true);
		expect(state.selectedImageIds).toEqual([]);

		// 5. Idle workspace returns false
		expect(handleEscapeOverlayOrSelection(runtime)).toBe(false);
	});

	it('yields in dismissOnly mode when no capture popover is open and ignores stale hidden IDs', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		const g1 = createTestCaptureGroup('g1', 0, 0);
		doc.applyRestoredState({ strokes: [], images: [], captureGroups: [g1] });
		state.setHiddenCaptureIds(['g1']);

		// dismissOnly yields when no capture popover is currently open
		expect(handleEscapeOverlayOrSelection(runtime, { dismissOnly: true })).toBe(false);
		expect(state.openCaptureSet.has('g1')).toBe(false);
		expect(state.getHiddenCaptureIds()).toEqual(['g1']);

		// dismissOnly still closes an actively open capture popover
		state.openCapture('g1');
		expect(handleEscapeOverlayOrSelection(runtime, { dismissOnly: true })).toBe(true);
		expect(state.openCaptureSet.has('g1')).toBe(false);

		// dismissOnly yields instead of clearing passive selection
		doc.clearDocument(true);
		state.clearHiddenCaptureIds();
		state.selectSingleImage('img-1');
		expect(handleEscapeOverlayOrSelection(runtime, { dismissOnly: true })).toBe(false);
		expect(state.selectedImageIds).toEqual(['img-1']);

		// Stale hidden IDs are cleared without returning a false positive when idle
		state.clearSelection();
		state.setHiddenCaptureIds(['stale-id']);
		expect(handleEscapeOverlayOrSelection(runtime)).toBe(false);
		expect(state.getHiddenCaptureIds()).toEqual([]);
	});

	it('prunes stale active move mode', () => {
		const { runtime, state } = createMockWorkspaceRuntime();
		state.setMovingCaptureId('missing');

		pruneActiveModes(runtime);
		expect(state.movingCaptureId).toBeNull();
	});

	it('preserves multi-selected captures while clearing images in selectCapture', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		doc.applyRestoredState({
			strokes: [],
			images: [],
			captureGroups: [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)]
		});
		state.setSelection({
			selectedCaptureIds: ['g1', 'g2'],
			selectedImageIds: ['img-1']
		});

		selectCapture(runtime, 'g1');

		expect(state.selectedCaptureIds).toEqual(['g1', 'g2']);
		expect(state.selectedImageIds).toEqual([]);

		// Deleted or unknown capture IDs must not be selected
		selectCapture(runtime, 'deleted-id');
		expect(state.selectedCaptureIds).toEqual(['g1', 'g2']);
	});

	it('selects images, toggles image move mode mutually exclusively, and prunes stale movingImageId', () => {
		const { runtime, doc, state, spies } = createMockWorkspaceRuntime();
		doc.addCaptureGroup(createTestCaptureGroup('g1', 0, 0));
		doc.addImage(createTestImage('img-1', 10, 20));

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
