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
		doc.captureGroups = [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)];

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
		doc.captureGroups = [g1, g2];

		// 1. Hide open capture popovers and remember hiddenCaptureIds
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openCaptureSet.has('g1')).toBe(false);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 2. Restore previously hidden capture popovers
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(false);

		// 3. Clear hidden IDs and close all, then Escape opens all when captureGroups exist
		state.clearHiddenCaptureIds();
		state.closeCapturePopovers('g1');
		handleEscapeOverlayOrSelection(runtime);
		expect(state.openCaptureSet.has('g1')).toBe(true);
		expect(state.openCaptureSet.has('g2')).toBe(true);

		// 4. With no capture groups, Escape clears selection
		doc.captureGroups = [];
		state.selectSingleImage('img-1');
		handleEscapeOverlayOrSelection(runtime);
		expect(state.selectedImageIds).toEqual([]);
	});

	it('prunes stale active move mode', () => {
		const { runtime, state } = createMockWorkspaceRuntime();
		state.setMovingCaptureId('missing');

		pruneActiveModes(runtime);
		expect(state.movingCaptureId).toBeNull();
	});

	it('preserves multi-selected captures while clearing images in selectCapture', () => {
		const { runtime, doc, state } = createMockWorkspaceRuntime();
		doc.captureGroups = [createTestCaptureGroup('g1', 0, 0), createTestCaptureGroup('g2', 200, 0)];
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
