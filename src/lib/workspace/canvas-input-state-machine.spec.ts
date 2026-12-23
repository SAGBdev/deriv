import { describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/camera.ts';
import type { Stroke } from '#lib/canvas/types.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import {
	CanvasInputStateMachine,
	type CanvasPointerStatePort
} from './canvas-input-state-machine.ts';
import type { CaptureGroup, WorkspaceMode } from './types.ts';

function makeStroke(id: string, x: number, y: number): Stroke {
	const points = [
		{ x, y, pressure: 0.5 },
		{ x: x + 40, y: y + 10, pressure: 0.5 }
	];
	return {
		id,
		points,
		bounds: computeBounds(points, 4),
		color: '#171614',
		baseWidth: 4
	};
}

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

function makePointerEvent(
	type: string,
	overrides: Partial<{
		button: number;
		pointerId: number;
		clientX: number;
		clientY: number;
		timeStamp: number;
		ctrlKey: boolean;
		metaKey: boolean;
		shiftKey: boolean;
		pointerType: string;
		pressure: number;
	}> = {}
): PointerEvent {
	return {
		type,
		button: 0,
		pointerId: 1,
		clientX: 0,
		clientY: 0,
		timeStamp: 10,
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		pointerType: 'mouse',
		pressure: 0.5,
		stopPropagation: vi.fn(),
		preventDefault: vi.fn(),
		...overrides
	} as unknown as PointerEvent;
}

function createHarness() {
	const doc = new CanvasDocumentState();
	let ctrlPressed = false;

	const state: CanvasPointerStatePort = {
		mode: 'write',
		get effectiveMode(): WorkspaceMode {
			return ctrlPressed ? 'select' : this.mode;
		},
		penWidth: 4,
		camera: { x: 0, y: 0, zoom: 1 },
		spacePressed: false,
		isPanning: false,
		selectedCaptureIds: [],
		get selectedCaptureSet() {
			return new Set(this.selectedCaptureIds);
		},
		selectedImageIds: [],
		get selectedImageSet() {
			return new Set(this.selectedImageIds);
		},
		selectedLinkId: null,
		hoveredCaptureId: null,
		hoveredImageId: null,
		hoveredLinkId: null,
		linkingFromCaptureId: null,
		draftCaptureRect: null
	};

	const scheduleRender = vi.fn();
	const schedulePersist = vi.fn();
	const markStrokesDirty = vi.fn();
	const markStrokesDeleted = vi.fn();
	const markImagesDirty = vi.fn();
	const createCaptureFromRect = vi.fn(() => null);
	const createLink = vi.fn(() => true);
	const completeLinkSelection = vi.fn(() => true);
	const cancelLinkPicker = vi.fn();
	const toggleCapturePopover = vi.fn();
	const announce = vi.fn();
	const flushSync = vi.fn((fn: () => void) => fn());

	const input = new CanvasInputStateMachine({
		doc,
		state,
		viewport: {
			canvas: null,
			hasCanvas: () => true,
			refreshCanvasRect: vi.fn(),
			getCanvasRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
			scheduleRender
		},
		persistence: {
			schedulePersist,
			markStrokesDirty,
			markStrokesDeleted,
			markImagesDirty
		},
		createCaptureFromRect,
		createLink,
		completeLinkSelection,
		cancelLinkPicker,
		toggleCapturePopover,
		announce,
		flushSync
	});

	return {
		doc,
		state,
		input,
		setCtrlPressed: (v: boolean) => {
			ctrlPressed = v;
		},
		spies: {
			scheduleRender,
			schedulePersist,
			markStrokesDirty,
			markStrokesDeleted,
			markImagesDirty,
			createCaptureFromRect,
			createLink,
			completeLinkSelection,
			cancelLinkPicker,
			toggleCapturePopover,
			announce,
			flushSync
		}
	};
}

describe('CanvasInputStateMachine', () => {
	it('draws a stroke on pointer down/move/up and commits it with dirty tracking', () => {
		const { doc, input, spies } = createHarness();

		input.handlePointerDown(
			makePointerEvent('pointerdown', { clientX: 20, clientY: 30, timeStamp: 1 })
		);
		expect(input.getRenderOverlayState().activeStroke).not.toBeNull();

		input.handlePointerMove(
			makePointerEvent('pointermove', { clientX: 60, clientY: 50, timeStamp: 20 })
		);
		input.finishPointer(makePointerEvent('pointerup', { clientX: 60, clientY: 50, timeStamp: 30 }));

		expect(input.getRenderOverlayState().activeStroke).toBeNull();
		expect(doc.strokeCount).toBe(1);
		expect(spies.markStrokesDirty).toHaveBeenCalledWith([doc.strokes[0].id]);
		expect(spies.schedulePersist).toHaveBeenCalledWith('strokes');
	});

	it('erases strokes near pointer in erase mode and takes a single undo snapshot per gesture', () => {
		const { doc, state, input, spies } = createHarness();
		doc.setStrokes([makeStroke('s1', 100, 100), makeStroke('s2', 300, 300)]);
		(state as { mode: WorkspaceMode }).mode = 'erase';

		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 105, clientY: 102 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 305, clientY: 302 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 305, clientY: 302 }));

		expect(doc.strokeCount).toBe(0);
		expect(doc.undoCount).toBe(1);
		expect(spies.markStrokesDeleted).toHaveBeenCalledWith(['s1']);
		expect(spies.markStrokesDeleted).toHaveBeenCalledWith(['s2']);
	});

	it('selects and drags capture groups and images through the shared drag setup with flushSync', () => {
		const { doc, state, input, spies } = createHarness();
		const g1 = makeGroup('g1', 50, 50);
		doc.captureGroups = [g1];
		doc.images = [
			{
				id: 'img-1',
				rect: { x: 250, y: 50, width: 100, height: 80 },
				canvas: {} as HTMLCanvasElement
			}
		];
		(state as { mode: WorkspaceMode }).mode = 'select';

		// Drag capture group
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 80, clientY: 80 }));
		expect(spies.flushSync).toHaveBeenCalledTimes(1);
		expect(state.selectedCaptureIds).toEqual(['g1']);
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 110, clientY: 100 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 110, clientY: 100 }));
		expect(g1.rect.x).toBe(80);
		expect(g1.rect.y).toBe(70);

		// Multi-select image with Shift and drag both
		input.handlePointerDown(
			makePointerEvent('pointerdown', { clientX: 280, clientY: 80, shiftKey: true })
		);
		expect(state.selectedCaptureIds).toEqual(['g1']);
		expect(state.selectedImageIds).toEqual(['img-1']);
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 300, clientY: 90 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 300, clientY: 90 }));
		expect(doc.images[0].rect.x).toBe(270);
		expect(g1.rect.x).toBe(100);
	});

	it('cancels handle drag cleanly via cancelActiveGesture', () => {
		const { doc, input } = createHarness();
		const g1 = makeGroup('g1', 100, 100);
		doc.captureGroups = [g1];

		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 100, clientY: 100 }), g1);
		input.moveHandleDrag(makePointerEvent('pointermove', { clientX: 160, clientY: 140 }));
		expect(doc.captureGroups[0].rect.x).toBe(160);

		expect(input.cancelActiveGesture()).toBe(true);
		expect(doc.captureGroups[0].rect.x).toBe(100);
		expect(doc.captureGroups[0].rect.y).toBe(100);
		expect(input.cancelActiveGesture()).toBe(false);
	});

	it('defers image.rect mutations and baseSceneVersion bumps until finishPointer and exposes draggedImageOffset', () => {
		const { doc, state, input, spies } = createHarness();
		doc.images = [
			{
				id: 'img-1',
				rect: { x: 100, y: 80, width: 120, height: 90 },
				canvas: {} as HTMLCanvasElement
			}
		];
		(state as { mode: WorkspaceMode }).mode = 'select';
		const initialVersion = doc.baseSceneVersion;

		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 120, clientY: 100 }));
		// Sub-2px move stays within deadzone: no offset, no rect mutation, no version bump
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 121, clientY: 101 }));
		expect(input.getRenderOverlayState().draggedImageOffset).toBeNull();
		expect(doc.images[0].rect).toEqual({ x: 100, y: 80, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion);

		// Move past deadzone: image.rect and baseSceneVersion stay unchanged, draggedImageOffset exposed
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 150, clientY: 120 }));
		const overlay1 = input.getRenderOverlayState().draggedImageOffset;
		expect(overlay1).not.toBeNull();
		expect(overlay1?.dx).toBe(30);
		expect(overlay1?.dy).toBe(20);
		expect(overlay1?.imageIds.has('img-1')).toBe(true);
		expect(doc.images[0].rect).toEqual({ x: 100, y: 80, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion);

		// Second move reuses the same imageIds Set reference and still avoids mutating rect/version
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 180, clientY: 145 }));
		const overlay2 = input.getRenderOverlayState().draggedImageOffset;
		expect(overlay2?.imageIds).toBe(overlay1?.imageIds);
		expect(overlay2?.dx).toBe(60);
		expect(overlay2?.dy).toBe(45);
		expect(doc.images[0].rect).toEqual({ x: 100, y: 80, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion);

		// finishPointer commits final rect and bumps baseSceneVersion once
		input.finishPointer(makePointerEvent('pointerup', { clientX: 180, clientY: 145 }));
		expect(input.getRenderOverlayState().draggedImageOffset).toBeNull();
		expect(doc.images[0].rect).toEqual({ x: 160, y: 125, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion + 1);
		expect(spies.markImagesDirty).toHaveBeenCalledWith(['img-1']);
		expect(spies.schedulePersist).toHaveBeenCalledWith('images');
	});

	it('cancels an active image drag without mutating image.rect or bumping baseSceneVersion', () => {
		const { doc, state, input } = createHarness();
		doc.images = [
			{
				id: 'img-1',
				rect: { x: 100, y: 80, width: 120, height: 90 },
				canvas: {} as HTMLCanvasElement
			}
		];
		(state as { mode: WorkspaceMode }).mode = 'select';
		const initialVersion = doc.baseSceneVersion;

		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 120, clientY: 100 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 170, clientY: 130 }));
		expect(input.getRenderOverlayState().draggedImageOffset).toEqual({
			imageIds: new Set(['img-1']),
			dx: 50,
			dy: 30
		});

		expect(input.cancelActiveGesture()).toBe(true);
		expect(input.getRenderOverlayState().draggedImageOffset).toBeNull();
		expect(doc.images[0].rect).toEqual({ x: 100, y: 80, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion);
		expect(doc.undoCount).toBe(0);
	});

	it('completes marquee capture gesture by delegating to createCaptureFromRect', () => {
		const { state, input, spies } = createHarness();
		(state as { mode: WorkspaceMode }).mode = 'capture';

		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 40, clientY: 40 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 180, clientY: 140 }));
		expect(input.getRenderOverlayState().selectionRect).toEqual({
			x: 40,
			y: 40,
			width: 140,
			height: 100
		});

		input.finishPointer(makePointerEvent('pointerup', { clientX: 180, clientY: 140 }));
		expect(input.getRenderOverlayState().selectionRect).toBeNull();
		expect(spies.createCaptureFromRect).toHaveBeenCalledWith(
			{ x: 40, y: 40, width: 140, height: 100 },
			{ animateFrom: { x: 40, y: 40, width: 140, height: 100 } }
		);
	});
});
