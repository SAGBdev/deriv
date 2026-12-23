import { describe, expect, it, vi } from 'vitest';
import { CanvasInputStateMachine } from './canvas-input-state-machine.ts';
import {
	createMockWorkspaceRuntime,
	createTestCaptureGroup as makeGroup,
	createTestStroke as makeStroke
} from './test-helpers.ts';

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

function createCaptureMock() {
	let captured: number | null = null;
	return {
		setPointerCapture: vi.fn((id: number) => {
			captured = id;
		}),
		hasPointerCapture: vi.fn((id: number) => captured === id),
		releasePointerCapture: vi.fn((id: number) => {
			if (captured === id) captured = null;
		})
	};
}

function createHarness(
	options: {
		canvas?: Element | null;
		canvasRect?: { left: number; top: number; width: number; height: number };
	} = {}
) {
	const base = createMockWorkspaceRuntime(options);
	const createCaptureFromRect = vi.fn(() => null);
	const createLink = vi.fn(() => true);
	const completeLinkSelection = vi.fn(() => true);
	const cancelLinkPicker = vi.fn();
	const toggleCapturePopover = vi.fn();
	const flushSync = vi.fn((fn: () => void) => fn());

	const input = new CanvasInputStateMachine({
		...base.runtime,
		createCaptureFromRect,
		createLink,
		completeLinkSelection,
		cancelLinkPicker,
		toggleCapturePopover,
		flushSync
	});

	return {
		doc: base.doc,
		state: base.state,
		input,
		setCtrlPressed: (v: boolean) => base.state.setCtrlPressed(v),
		spies: {
			scheduleRender: base.spies.scheduleRender,
			schedulePersist: base.spies.schedulePersist,
			markStrokesDirty: base.spies.markStrokesDirty,
			markStrokesDeleted: base.spies.markStrokesDeleted,
			markImagesDirty: base.spies.markImagesDirty,
			createCaptureFromRect,
			createLink,
			completeLinkSelection,
			cancelLinkPicker,
			toggleCapturePopover,
			announce: base.spies.announce,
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
		state.setMode('erase');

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
		state.setMode('select');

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
		state.setMode('select');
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
		state.setMode('select');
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
		state.setMode('capture');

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

	it('clears selectedLinkId when selecting a capture or image via handle drag or marquee click', () => {
		const { doc, state, input } = createHarness();
		const g1 = makeGroup('g1', 50, 50);
		doc.captureGroups = [g1];
		doc.images = [
			{
				id: 'img-1',
				rect: { x: 250, y: 50, width: 100, height: 80 },
				canvas: {} as HTMLCanvasElement
			}
		];

		// Handle drag on capture clears selectedLinkId
		state.selectLink('link-1');
		expect(state.selectedLinkId).toBe('link-1');
		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 80, clientY: 80 }), g1);
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedCaptureIds).toEqual(['g1']);
		input.finishHandleDrag(makePointerEvent('pointerup', { clientX: 80, clientY: 80 }));

		// Marquee click on capture clears selectedLinkId
		state.setMode('capture');
		state.selectLink('link-2');
		expect(state.selectedLinkId).toBe('link-2');
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 80, clientY: 80 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 80, clientY: 80 }));
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedCaptureIds).toEqual(['g1']);

		// Marquee click on image clears selectedLinkId
		state.selectLink('link-3');
		expect(state.selectedLinkId).toBe('link-3');
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 280, clientY: 80 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 280, clientY: 80 }));
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedImageIds).toEqual(['img-1']);
	});

	it('cancels draw, marquee, link-drag, pan, and erase on pointercancel without committing', () => {
		const canvas = createCaptureMock();
		const { doc, state, input, spies } = createHarness({ canvas: canvas as unknown as Element });

		// draw
		state.setMode('write');
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 50, clientY: 50 }));
		input.finishPointer(makePointerEvent('pointercancel', { clientX: 50, clientY: 50 }));
		expect(input.getRenderOverlayState().activeStroke).toBeNull();
		expect(doc.strokeCount).toBe(0);
		expect(canvas.releasePointerCapture).toHaveBeenCalledTimes(1);

		// marquee
		state.setMode('capture');
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 20, clientY: 20 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 120, clientY: 120 }));
		input.finishPointer(makePointerEvent('pointercancel', { clientX: 120, clientY: 120 }));
		expect(input.getRenderOverlayState().selectionRect).toBeNull();
		expect(spies.createCaptureFromRect).not.toHaveBeenCalled();

		// canvas link-drag
		const g1 = makeGroup('g1', 10, 10);
		const g2 = makeGroup('g2', 200, 10);
		doc.captureGroups = [g1, g2];
		state.setMode('link');
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 30, clientY: 30 }));
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 220, clientY: 30 }));
		expect(input.getRenderOverlayState().linkDrag?.targetId).toBe('g2');
		input.finishPointer(makePointerEvent('pointercancel', { clientX: 220, clientY: 30 }));
		expect(input.getRenderOverlayState().linkDrag).toBeNull();
		expect(spies.createLink).not.toHaveBeenCalled();

		// handle link-drag
		input.startHandleLinkDrag(makePointerEvent('pointerdown', { clientX: 30, clientY: 30 }), g1);
		input.moveHandleLinkDrag(makePointerEvent('pointermove', { clientX: 220, clientY: 30 }));
		expect(input.getRenderOverlayState().linkDrag?.targetId).toBe('g2');
		input.finishHandleLinkDrag(makePointerEvent('pointercancel', { clientX: 220, clientY: 30 }));
		expect(input.getRenderOverlayState().linkDrag).toBeNull();
		expect(input.consumeLastLinkDragMoved()).toBe(false);
		expect(spies.createLink).not.toHaveBeenCalled();

		// pan
		spies.schedulePersist.mockClear();
		input.handlePointerDown(
			makePointerEvent('pointerdown', { button: 1, clientX: 50, clientY: 50 })
		);
		expect(state.isPanning).toBe(true);
		input.finishPointer(makePointerEvent('pointercancel', { button: 1, clientX: 90, clientY: 90 }));
		expect(state.isPanning).toBe(false);
		expect(spies.schedulePersist).not.toHaveBeenCalledWith('camera');

		// erase keeps already-applied undo snapshot
		doc.setStrokes([makeStroke('s1', 100, 100)]);
		state.setMode('erase');
		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 105, clientY: 102 }));
		expect(doc.strokeCount).toBe(0);
		expect(doc.undoCount).toBe(1);
		input.finishPointer(makePointerEvent('pointercancel', { clientX: 105, clientY: 102 }));
		expect(doc.undoCount).toBe(1);

		// Subsequent pointerdown is not blocked after cancel
		state.setMode('write');
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 5, clientY: 5 })
		);
		expect(input.getRenderOverlayState().activeStroke).not.toBeNull();
		input.finishPointer(
			makePointerEvent('pointercancel', { pointerId: 2, clientX: 5, clientY: 5 })
		);
		expect(input.getRenderOverlayState().activeStroke).toBeNull();
	});

	it('releases pointer state after Escape cancelActiveGesture so subsequent input works', () => {
		const canvas = createCaptureMock();
		const { doc, state, input, spies } = createHarness({ canvas: canvas as unknown as Element });
		const g1 = makeGroup('g1', 10, 10);
		const g2 = makeGroup('g2', 200, 10);
		doc.captureGroups = [g1, g2];

		// link-drag cancel allows next pointerdown
		state.setMode('link');
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 1, clientX: 30, clientY: 30 })
		);
		input.handlePointerMove(
			makePointerEvent('pointermove', { pointerId: 1, clientX: 220, clientY: 30 })
		);
		expect(input.cancelActiveGesture()).toBe(true);
		expect(input.getRenderOverlayState().linkDrag).toBeNull();
		expect(spies.createLink).not.toHaveBeenCalled();
		expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);

		// marquee cancel allows next pointerdown
		state.setMode('capture');
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 10, clientY: 10 })
		);
		input.handlePointerMove(
			makePointerEvent('pointermove', { pointerId: 2, clientX: 90, clientY: 90 })
		);
		expect(input.cancelActiveGesture()).toBe(true);
		expect(input.getRenderOverlayState().selectionRect).toBeNull();

		// draw cancel drops stroke
		state.setMode('write');
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 3, clientX: 10, clientY: 10 })
		);
		input.handlePointerMove(
			makePointerEvent('pointermove', { pointerId: 3, clientX: 50, clientY: 50 })
		);
		expect(input.cancelActiveGesture()).toBe(true);
		expect(input.getRenderOverlayState().activeStroke).toBeNull();
		expect(doc.strokeCount).toBe(0);

		// pan cancel clears isPanning without persisting
		spies.schedulePersist.mockClear();
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 4, button: 1, clientX: 0, clientY: 0 })
		);
		expect(state.isPanning).toBe(true);
		expect(input.cancelActiveGesture()).toBe(true);
		expect(state.isPanning).toBe(false);
		expect(spies.schedulePersist).not.toHaveBeenCalledWith('camera');

		// idle returns false
		expect(input.cancelActiveGesture()).toBe(false);
	});

	it('cleans up panning, frozen chains, capture, and moved flags in resetTransientState', () => {
		const canvas = createCaptureMock();
		const { doc, state, input } = createHarness({ canvas: canvas as unknown as Element });
		const g1 = makeGroup('g1', 50, 50);
		doc.captureGroups = [g1];
		const unfreezeSpy = vi.spyOn(doc, 'unfreezeChains');

		// During handle drag
		input.startHandleDrag(
			makePointerEvent('pointerdown', { pointerId: 1, clientX: 60, clientY: 60 }),
			g1
		);
		input.moveHandleDrag(
			makePointerEvent('pointermove', { pointerId: 1, clientX: 120, clientY: 90 })
		);
		input.finishHandleDrag(
			makePointerEvent('pointerup', { pointerId: 1, clientX: 120, clientY: 90 })
		);
		expect(unfreezeSpy).toHaveBeenCalledTimes(1);

		// Start another drag and reset mid-flight
		unfreezeSpy.mockClear();
		input.startHandleDrag(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 120, clientY: 90 }),
			g1
		);
		input.resetTransientState();
		expect(unfreezeSpy).toHaveBeenCalledTimes(1);
		expect(input.consumeLastHandleDragMoved()).toBe(false);

		// Pan reset clears isPanning and releases canvas capture
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 3, button: 1, clientX: 10, clientY: 10 })
		);
		expect(state.isPanning).toBe(true);
		input.resetTransientState();
		expect(state.isPanning).toBe(false);
		expect(canvas.releasePointerCapture).toHaveBeenCalledWith(3);

		// Link moved flag reset
		const g2 = makeGroup('g2', 300, 50);
		doc.captureGroups = [g1, g2];
		input.startHandleLinkDrag(
			makePointerEvent('pointerdown', { pointerId: 4, clientX: 130, clientY: 100 }),
			g1
		);
		input.moveHandleLinkDrag(
			makePointerEvent('pointermove', { pointerId: 4, clientX: 200, clientY: 100 })
		);
		input.resetTransientState();
		expect(input.consumeLastLinkDragMoved()).toBe(false);
		expect(input.getRenderOverlayState().linkDrag).toBeNull();
	});

	it('uses zoomed canvas coordinates for handle drags, releases handle capture, and announces link creation', () => {
		const originalHTMLElement = globalThis.HTMLElement;
		class FakeHTMLElement {
			private captured: number | null = null;
			setPointerCapture = vi.fn((id: number) => {
				this.captured = id;
			});
			hasPointerCapture = vi.fn((id: number) => this.captured === id);
			releasePointerCapture = vi.fn((id: number) => {
				if (this.captured === id) this.captured = null;
			});
		}
		globalThis.HTMLElement = FakeHTMLElement as unknown as typeof HTMLElement;
		try {
			const { doc, state, input, spies } = createHarness({
				canvasRect: { left: 40, top: 20, width: 800, height: 600 }
			});
			const g1 = makeGroup('g1', 100, 100);
			const g2 = makeGroup('g2', 250, 100);
			doc.captureGroups = [g1, g2];
			state.setCamera({ x: 50, y: 25, zoom: 2 });

			const dragHandle = new FakeHTMLElement();
			input.startHandleDrag(
				{
					...makePointerEvent('pointerdown', { pointerId: 7, clientX: 140, clientY: 170 }),
					currentTarget: dragHandle
				} as unknown as PointerEvent,
				g1
			);
			input.moveHandleDrag(
				makePointerEvent('pointermove', { pointerId: 7, clientX: 240, clientY: 210 })
			);
			expect(g1.rect.x).toBe(150);
			expect(g1.rect.y).toBe(120);
			input.finishHandleDrag(
				makePointerEvent('pointerup', { pointerId: 7, clientX: 240, clientY: 210 })
			);
			expect(dragHandle.releasePointerCapture).toHaveBeenCalledWith(7);
			expect(input.consumeLastHandleDragMoved()).toBe(true);

			// Canvas link drag announces consistently with handle link drag
			// g1 is now at (150, 120)-(250, 180), g2 is at (250, 100)-(350, 160)
			// With rect (40,20) and camera (50,25, zoom=2):
			// world (200, 150) -> screen ((200-50)*2 + 40, (150-25)*2 + 20) = (340, 270)
			// world (300, 130) -> screen ((300-50)*2 + 40, (130-25)*2 + 20) = (540, 230)
			state.setMode('link');
			input.handlePointerDown(
				makePointerEvent('pointerdown', { pointerId: 8, clientX: 340, clientY: 270 })
			);
			input.handlePointerMove(
				makePointerEvent('pointermove', { pointerId: 8, clientX: 540, clientY: 230 })
			);
			input.finishPointer(
				makePointerEvent('pointerup', { pointerId: 8, clientX: 540, clientY: 230 })
			);
			expect(spies.createLink).toHaveBeenCalledWith('g1', 'g2');
			expect(spies.announce).toHaveBeenCalledWith('Linked captures into a derivation chain.');
		} finally {
			globalThis.HTMLElement = originalHTMLElement;
		}
	});

	it('ignores micro-jitter before the deadzone and records undo when dragging an empty capture', () => {
		const { doc, input } = createHarness();
		const g1 = makeGroup('g1', 100, 100);
		doc.captureGroups = [g1];

		// 1px jitter does not shift the capture rect or push undo history
		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 120, clientY: 120 }), g1);
		input.moveHandleDrag(makePointerEvent('pointermove', { clientX: 121, clientY: 120 }));
		expect(g1.rect).toEqual({ x: 100, y: 100, width: 100, height: 60 });
		expect(doc.undoCount).toBe(0);
		input.finishHandleDrag(makePointerEvent('pointerup', { clientX: 121, clientY: 120 }));
		expect(g1.rect).toEqual({ x: 100, y: 100, width: 100, height: 60 });
		expect(doc.undoCount).toBe(0);

		// Dragging an empty capture beyond deadzone pushes an undo snapshot
		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 120, clientY: 120 }), g1);
		input.moveHandleDrag(makePointerEvent('pointermove', { clientX: 150, clientY: 140 }));
		input.finishHandleDrag(makePointerEvent('pointerup', { clientX: 150, clientY: 140 }));
		expect(g1.rect.x).toBe(130);
		expect(g1.rect.y).toBe(120);
		expect(doc.undoCount).toBe(1);
	});

	it('defers link-picker completion and cancellation to pointerup and aborts on drag-away, pointercancel, or lostpointercapture', () => {
		const canvas = createCaptureMock();
		const { doc, state, input, spies } = createHarness({ canvas: canvas as unknown as Element });
		const g1 = makeGroup('g1', 20, 20);
		const g2 = makeGroup('g2', 200, 20);
		const g3 = makeGroup('g3', 400, 20);
		doc.captureGroups = [g1, g2, g3];
		state.setLinkingFromCaptureId('g1');

		// pointerdown on eligible target g2 must not complete or cancel immediately
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 1, clientX: 240, clientY: 50 })
		);
		expect(spies.completeLinkSelection).not.toHaveBeenCalled();
		expect(spies.cancelLinkPicker).not.toHaveBeenCalled();
		expect(canvas.setPointerCapture).toHaveBeenCalledWith(1);

		// Moving off g2 before pointerup aborts and leaves linkingFromCaptureId active
		input.handlePointerMove(
			makePointerEvent('pointermove', { pointerId: 1, clientX: 440, clientY: 50 })
		);
		input.finishPointer(makePointerEvent('pointerup', { pointerId: 1, clientX: 440, clientY: 50 }));
		expect(spies.completeLinkSelection).not.toHaveBeenCalled();
		expect(spies.cancelLinkPicker).not.toHaveBeenCalled();
		expect(state.linkingFromCaptureId).toBe('g1');
		expect(canvas.releasePointerCapture).toHaveBeenCalledWith(1);

		// pointercancel aborts pending target press
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 240, clientY: 50 })
		);
		input.finishPointer(
			makePointerEvent('pointercancel', { pointerId: 2, clientX: 240, clientY: 50 })
		);
		expect(spies.completeLinkSelection).not.toHaveBeenCalled();
		expect(spies.cancelLinkPicker).not.toHaveBeenCalled();
		expect(state.linkingFromCaptureId).toBe('g1');

		// lostpointercapture aborts pending target press without committing
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 3, clientX: 240, clientY: 50 })
		);
		input.finishPointer(
			makePointerEvent('lostpointercapture', { pointerId: 3, clientX: 240, clientY: 50 })
		);
		expect(spies.completeLinkSelection).not.toHaveBeenCalled();
		expect(spies.cancelLinkPicker).not.toHaveBeenCalled();

		// Deliberate press + release on same eligible target commits
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 4, clientX: 240, clientY: 50 })
		);
		input.finishPointer(makePointerEvent('pointerup', { pointerId: 4, clientX: 242, clientY: 51 }));
		expect(spies.completeLinkSelection).toHaveBeenCalledTimes(1);
		expect(spies.completeLinkSelection).toHaveBeenCalledWith('g2');

		// Empty canvas press dragged past threshold aborts cancellation
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 5, clientX: 500, clientY: 300 })
		);
		expect(spies.cancelLinkPicker).not.toHaveBeenCalled();
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 5, clientX: 530, clientY: 300 })
		);
		expect(spies.cancelLinkPicker).not.toHaveBeenCalled();

		// Empty canvas press released within click threshold cancels link picker
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 6, clientX: 500, clientY: 300 })
		);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 6, clientX: 503, clientY: 302 })
		);
		expect(spies.cancelLinkPicker).toHaveBeenCalledTimes(1);
	});

	it('defers link selection and empty-canvas selection clearing to pointerup in select and link modes', () => {
		const { doc, state, input } = createHarness();
		const g1 = makeGroup('g1', 50, 50);
		const g2 = makeGroup('g2', 250, 50);
		doc.captureGroups = [g1, g2];
		doc.createLink('g1', 'g2');
		const linkId = doc.links[0].id;
		// Link runs between right edge of g1 (150, 80) and left edge of g2 (250, 80); midpoint is (200, 80)

		// Select mode: link press does not mutate on pointerdown; dragging off or cancelling aborts
		state.setMode('select');
		state.selectSingleCapture('g1');

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 1, clientX: 200, clientY: 80 })
		);
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedCaptureIds).toEqual(['g1']);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 1, clientX: 200, clientY: 200 })
		);
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedCaptureIds).toEqual(['g1']);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 200, clientY: 80 })
		);
		input.finishPointer(
			makePointerEvent('pointercancel', { pointerId: 2, clientX: 200, clientY: 80 })
		);
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedCaptureIds).toEqual(['g1']);

		// Deliberate release on link commits selection
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 3, clientX: 200, clientY: 80 })
		);
		expect(state.selectedLinkId).toBeNull();
		input.finishPointer(makePointerEvent('pointerup', { pointerId: 3, clientX: 200, clientY: 80 }));
		expect(state.selectedLinkId).toBe(linkId);
		expect(state.selectedCaptureIds).toEqual([]);

		// Empty canvas press in select mode: drag away or pointercancel preserves selection; tap clears
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 4, clientX: 500, clientY: 300 })
		);
		expect(state.selectedLinkId).toBe(linkId);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 4, clientX: 530, clientY: 300 })
		);
		expect(state.selectedLinkId).toBe(linkId);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 5, clientX: 500, clientY: 300 })
		);
		input.finishPointer(
			makePointerEvent('pointercancel', { pointerId: 5, clientX: 500, clientY: 300 })
		);
		expect(state.selectedLinkId).toBe(linkId);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 6, clientX: 500, clientY: 300 })
		);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 6, clientX: 503, clientY: 302 })
		);
		expect(state.selectedLinkId).toBeNull();

		// Link mode: link selection and empty-canvas clearing also defer to pointerup
		state.setMode('link');
		state.selectSingleCapture('g1');

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 7, clientX: 200, clientY: 80 })
		);
		expect(state.selectedLinkId).toBeNull();
		expect(state.selectedCaptureIds).toEqual(['g1']);
		input.finishPointer(makePointerEvent('pointerup', { pointerId: 7, clientX: 200, clientY: 80 }));
		expect(state.selectedLinkId).toBe(linkId);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 8, clientX: 500, clientY: 300 })
		);
		expect(state.selectedLinkId).toBe(linkId);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 8, clientX: 530, clientY: 300 })
		);
		expect(state.selectedLinkId).toBe(linkId);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 9, clientX: 500, clientY: 300 })
		);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 9, clientX: 502, clientY: 301 })
		);
		expect(state.selectedLinkId).toBeNull();
	});

	it('restores prior selection and geometry when cancelling canvas or handle group drags', () => {
		const { doc, state, input } = createHarness();
		const g1 = makeGroup('g1', 50, 50);
		const g2 = makeGroup('g2', 250, 50);
		doc.captureGroups = [g1, g2];
		doc.images = [
			{
				id: 'img-1',
				rect: { x: 50, y: 200, width: 100, height: 80 },
				canvas: {} as HTMLCanvasElement
			}
		];
		doc.createLink('g1', 'g2');
		const linkId = doc.links[0].id;

		// Canvas drag cancelled via pointercancel restores prior selected link and rect
		state.setMode('select');
		state.selectLink(linkId);
		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 1, clientX: 80, clientY: 80 })
		);
		expect(state.selectedCaptureIds).toEqual(['g1']);
		expect(state.selectedLinkId).toBeNull();
		input.handlePointerMove(
			makePointerEvent('pointermove', { pointerId: 1, clientX: 140, clientY: 110 })
		);
		expect(g1.rect.x).toBe(110);
		input.finishPointer(
			makePointerEvent('pointercancel', { pointerId: 1, clientX: 140, clientY: 110 })
		);
		expect(g1.rect).toEqual({ x: 50, y: 50, width: 100, height: 60 });
		expect(state.selectedLinkId).toBe(linkId);
		expect(state.selectedCaptureIds).toEqual([]);
		expect(state.selectedImageIds).toEqual([]);

		// Handle drag cancelled via cancelActiveGesture (Escape) restores prior image selection and rect
		state.selectSingleImage('img-1');
		input.startHandleDrag(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 280, clientY: 80 }),
			g2
		);
		expect(state.selectedCaptureIds).toEqual(['g2']);
		expect(state.selectedImageIds).toEqual([]);
		input.moveHandleDrag(
			makePointerEvent('pointermove', { pointerId: 2, clientX: 340, clientY: 120 })
		);
		expect(g2.rect.x).toBe(310);
		expect(input.cancelActiveGesture()).toBe(true);
		expect(g2.rect).toEqual({ x: 250, y: 50, width: 100, height: 60 });
		expect(state.selectedImageIds).toEqual(['img-1']);
		expect(state.selectedCaptureIds).toEqual([]);
		expect(state.selectedLinkId).toBeNull();

		// Handle drag cancelled via pointercancel restores prior capture selection
		state.selectSingleCapture('g1');
		input.startHandleDrag(
			makePointerEvent('pointerdown', { pointerId: 3, clientX: 280, clientY: 80 }),
			g2
		);
		expect(state.selectedCaptureIds).toEqual(['g2']);
		input.finishHandleDrag(
			makePointerEvent('pointercancel', { pointerId: 3, clientX: 320, clientY: 100 })
		);
		expect(state.selectedCaptureIds).toEqual(['g1']);
	});
});
