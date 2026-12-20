import { describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/camera.ts';
import type { CanvasMode, Stroke } from '#lib/canvas/types.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import {
	CanvasInputStateMachine,
	type CanvasInputMutableState
} from './canvas-input-state-machine.ts';
import type { CaptureGroup } from './types.ts';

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

function makeKeyEvent(
	key: string,
	overrides: Partial<{
		code: string;
		ctrlKey: boolean;
		metaKey: boolean;
		shiftKey: boolean;
		altKey: boolean;
		target: EventTarget | null;
	}> = {}
): KeyboardEvent {
	return {
		key,
		code: overrides.code ?? '',
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		altKey: false,
		target: null,
		preventDefault: vi.fn(),
		...overrides
	} as unknown as KeyboardEvent;
}

function createHarness() {
	const doc = new CanvasDocumentState();
	let modalOpen = false;
	let nativeDialogOpen = false;

	const state: CanvasInputMutableState = {
		mode: 'write',
		get effectiveMode(): CanvasMode {
			return this.ctrlPressed ? 'select' : this.mode;
		},
		penWidth: 4,
		camera: { x: 0, y: 0, zoom: 1 },
		spacePressed: false,
		ctrlPressed: false,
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
		get hasSelection() {
			return (
				this.selectedCaptureIds.length > 0 ||
				this.selectedImageIds.length > 0 ||
				this.selectedLinkId !== null
			);
		},
		openChainId: null,
		zoomedChainId: null,
		movingCaptureId: null,
		linkingFromCaptureId: null,
		isDragOver: false
	};

	const scheduleRender = vi.fn();
	const schedulePersist = vi.fn();
	const markStrokesDirty = vi.fn();
	const markStrokesDeleted = vi.fn();
	const markImagesDirty = vi.fn();
	const nudgeCapture = vi.fn();
	const undo = vi.fn();
	const redo = vi.fn();
	const requestClear = vi.fn();
	const toggleSidebar = vi.fn();
	const announce = vi.fn();

	const input = new CanvasInputStateMachine({
		doc,
		state,
		viewport: {
			canvas: null,
			hasCanvas: () => true,
			isEventTargetCanvas: () => false,
			refreshCanvasRect: vi.fn(),
			getCanvasRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
			fitRects: () => ({ x: 0, y: 0, zoom: 1 }),
			scheduleRender
		},
		persistence: {
			schedulePersist,
			markStrokesDirty,
			markStrokesDeleted,
			markImagesDirty
		},
		host: {
			getActiveModelSummary: () => 'Mock',
			isSettingsOpen: () => false,
			closeSettings: vi.fn(),
			isModalOpen: () => modalOpen,
			areSingleKeyShortcutsEnabled: () => true,
			requestClear,
			toggleSidebar,
			hasOpenNativeDialog: () => nativeDialogOpen,
			prefersReducedMotion: () => true,
			hasTextSelection: () => false
		},
		runCaptureGroup: () => Promise.resolve(),
		nudgeCapture,
		toggleCapturePopover: vi.fn(),
		undo,
		redo,
		pasteCopiedCaptures: vi.fn(),
		addCanvasImage: () => Promise.resolve(),
		deleteSelectedCaptureGroups: vi.fn(),
		announce
	});

	return {
		doc,
		state,
		input,
		setModalOpen: (v: boolean) => {
			modalOpen = v;
		},
		setNativeDialogOpen: (v: boolean) => {
			nativeDialogOpen = v;
		},
		spies: {
			scheduleRender,
			schedulePersist,
			markStrokesDirty,
			markStrokesDeleted,
			nudgeCapture,
			undo,
			redo,
			announce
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
		state.mode = 'erase';

		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 105, clientY: 102 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 305, clientY: 302 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 305, clientY: 302 }));

		expect(doc.strokeCount).toBe(0);
		expect(doc.undoCount).toBe(1);
		expect(spies.markStrokesDeleted).toHaveBeenCalledWith(['s1']);
		expect(spies.markStrokesDeleted).toHaveBeenCalledWith(['s2']);
	});

	it('zooms camera at pointer coordinates on wheel events', () => {
		const { state, input, spies } = createHarness();
		const preventDefault = vi.fn();
		const wheelEvent = {
			clientX: 200,
			clientY: 150,
			deltaY: -120,
			preventDefault
		} as unknown as WheelEvent;

		input.handleWheel(wheelEvent);

		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(state.camera.zoom).toBeGreaterThan(1);
		expect(spies.schedulePersist).toHaveBeenCalledWith('camera');
	});

	it('dispatches keyboard shortcuts and blocks them when native dialogs are open', () => {
		const { state, input, setNativeDialogOpen, spies } = createHarness();

		input.handleKeyDown(makeKeyEvent('e', { code: 'KeyE' }));
		expect(state.mode).toBe('erase');

		setNativeDialogOpen(true);
		input.handleKeyDown(makeKeyEvent('w', { code: 'KeyW' }));
		expect(state.mode).toBe('erase');

		setNativeDialogOpen(false);
		state.movingCaptureId = 'g1';
		input.handleKeyDown(makeKeyEvent('ArrowRight', { shiftKey: true }));
		expect(spies.nudgeCapture).toHaveBeenCalledWith('g1', 40, 0);

		input.handleKeyDown(makeKeyEvent('Escape'));
		expect(state.movingCaptureId).toBeNull();
	});

	it('hit-tests capture groups and cancels handle drag cleanly on Escape', () => {
		const { doc, input } = createHarness();
		const g1 = makeGroup('g1', 100, 100);
		doc.captureGroups = [g1];

		expect(input.findCaptureGroupAt(120, 120)?.id).toBe('g1');
		expect(input.findCaptureGroupAt(10, 10)).toBeUndefined();

		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 100, clientY: 100 }), g1);
		input.moveHandleDrag(makePointerEvent('pointermove', { clientX: 160, clientY: 140 }));
		expect(doc.captureGroups[0].rect.x).toBe(160);

		input.handleKeyDown(makeKeyEvent('Escape'));
		expect(doc.captureGroups[0].rect.x).toBe(100);
		expect(doc.captureGroups[0].rect.y).toBe(100);
	});

	it('returns false without side effects when creating a link that already exists', () => {
		const { doc, state, input, spies } = createHarness();
		doc.captureGroups = [makeGroup('g1', 0, 0), makeGroup('g2', 200, 0)];

		expect(input.createLink('g1', 'g2')).toBe(true);
		expect(doc.links).toHaveLength(1);
		expect(state.openChainId).not.toBeNull();

		const existingLinkId = doc.links[0].id;
		state.selectedLinkId = existingLinkId;
		state.linkingFromCaptureId = 'g1';
		spies.scheduleRender.mockClear();
		spies.schedulePersist.mockClear();
		spies.announce.mockClear();

		expect(input.completeLinkSelection('g2')).toBe(false);
		expect(doc.links).toHaveLength(1);
		expect(state.selectedLinkId).toBe(existingLinkId);
		expect(spies.scheduleRender).not.toHaveBeenCalled();
		expect(spies.schedulePersist).not.toHaveBeenCalled();
		expect(spies.announce).not.toHaveBeenCalled();
	});
});
