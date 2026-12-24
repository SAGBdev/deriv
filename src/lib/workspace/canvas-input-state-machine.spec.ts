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
	const toggleCapturePopover = vi.fn();
	const flushSync = vi.fn((fn: () => void) => fn());

	const input = new CanvasInputStateMachine({
		...base.runtime,
		createCaptureFromRect,
		toggleCapturePopover,
		flushSync
	});

	return {
		doc: base.doc,
		state: base.state,
		input,
		spies: {
			scheduleRender: base.spies.scheduleRender,
			schedulePersist: base.spies.schedulePersist,
			createCaptureFromRect,
			toggleCapturePopover,
			announce: base.spies.announce,
			flushSync
		}
	};
}

describe('CanvasInputStateMachine', () => {
	it('draws a stroke on pointer down/move/up and schedules persistence', () => {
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
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);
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
		expect(spies.schedulePersist).toHaveBeenCalledTimes(2);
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

		input.handlePointerDown(makePointerEvent('pointerdown', { clientX: 80, clientY: 80 }));
		expect(spies.flushSync).toHaveBeenCalledTimes(1);
		expect(state.selectedCaptureIds).toEqual(['g1']);
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 110, clientY: 100 }));
		input.finishPointer(makePointerEvent('pointerup', { clientX: 110, clientY: 100 }));
		expect(g1.rect.x).toBe(80);
		expect(g1.rect.y).toBe(70);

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
		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 121, clientY: 101 }));
		expect(input.getRenderOverlayState().draggedImageOffset).toBeNull();
		expect(doc.images[0].rect).toEqual({ x: 100, y: 80, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion);

		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 150, clientY: 120 }));
		const overlay1 = input.getRenderOverlayState().draggedImageOffset;
		expect(overlay1).not.toBeNull();
		expect(overlay1?.dx).toBe(30);
		expect(overlay1?.dy).toBe(20);
		expect(overlay1?.imageIds.has('img-1')).toBe(true);
		expect(doc.images[0].rect).toEqual({ x: 100, y: 80, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion);

		input.handlePointerMove(makePointerEvent('pointermove', { clientX: 180, clientY: 145 }));
		const overlay2 = input.getRenderOverlayState().draggedImageOffset;
		expect(overlay2?.imageIds).toBe(overlay1?.imageIds);
		expect(overlay2?.dx).toBe(60);
		expect(overlay2?.dy).toBe(45);

		input.finishPointer(makePointerEvent('pointerup', { clientX: 180, clientY: 145 }));
		expect(input.getRenderOverlayState().draggedImageOffset).toBeNull();
		expect(doc.images[0].rect).toEqual({ x: 160, y: 125, width: 120, height: 90 });
		expect(doc.baseSceneVersion).toBe(initialVersion + 1);
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);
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

	it('cancels draw, marquee, pan, and erase on pointercancel without committing', () => {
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

		// pan
		spies.schedulePersist.mockClear();
		input.handlePointerDown(
			makePointerEvent('pointerdown', { button: 1, clientX: 50, clientY: 50 })
		);
		expect(state.isPanning).toBe(true);
		input.finishPointer(makePointerEvent('pointercancel', { button: 1, clientX: 90, clientY: 90 }));
		expect(state.isPanning).toBe(false);
		expect(spies.schedulePersist).not.toHaveBeenCalled();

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
		expect(canvas.releasePointerCapture).toHaveBeenCalledWith(2);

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
		expect(spies.schedulePersist).not.toHaveBeenCalled();

		// idle returns false
		expect(input.cancelActiveGesture()).toBe(false);
	});

	it('cleans up panning, capture, and moved flags in resetTransientState', () => {
		const canvas = createCaptureMock();
		const { doc, state, input } = createHarness({ canvas: canvas as unknown as Element });
		const g1 = makeGroup('g1', 50, 50);
		doc.captureGroups = [g1];

		input.startHandleDrag(
			makePointerEvent('pointerdown', { pointerId: 2, clientX: 60, clientY: 60 }),
			g1
		);
		input.resetTransientState();
		expect(input.consumeLastHandleDragMoved()).toBe(false);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 3, button: 1, clientX: 10, clientY: 10 })
		);
		expect(state.isPanning).toBe(true);
		input.resetTransientState();
		expect(state.isPanning).toBe(false);
		expect(canvas.releasePointerCapture).toHaveBeenCalledWith(3);
	});

	it('uses zoomed canvas coordinates for handle drags and releases handle capture', () => {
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
			const { doc, state, input } = createHarness({
				canvasRect: { left: 40, top: 20, width: 800, height: 600 }
			});
			const g1 = makeGroup('g1', 100, 100);
			doc.captureGroups = [g1];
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
		} finally {
			globalThis.HTMLElement = originalHTMLElement;
		}
	});

	it('ignores micro-jitter before the deadzone and records undo when dragging an empty capture', () => {
		const { doc, input } = createHarness();
		const g1 = makeGroup('g1', 100, 100);
		doc.captureGroups = [g1];

		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 120, clientY: 120 }), g1);
		input.moveHandleDrag(makePointerEvent('pointermove', { clientX: 121, clientY: 120 }));
		expect(g1.rect).toEqual({ x: 100, y: 100, width: 100, height: 60 });
		expect(doc.undoCount).toBe(0);
		input.finishHandleDrag(makePointerEvent('pointerup', { clientX: 121, clientY: 120 }));
		expect(g1.rect).toEqual({ x: 100, y: 100, width: 100, height: 60 });
		expect(doc.undoCount).toBe(0);

		input.startHandleDrag(makePointerEvent('pointerdown', { clientX: 120, clientY: 120 }), g1);
		input.moveHandleDrag(makePointerEvent('pointermove', { clientX: 150, clientY: 140 }));
		input.finishHandleDrag(makePointerEvent('pointerup', { clientX: 150, clientY: 140 }));
		expect(g1.rect.x).toBe(130);
		expect(g1.rect.y).toBe(120);
		expect(doc.undoCount).toBe(1);
	});

	it('defers empty-canvas selection clearing to pointerup and restores prior selection on cancel', () => {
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

		// Empty canvas press in select mode: drag away or pointercancel preserves selection; tap clears
		state.setMode('select');
		state.selectSingleCapture('g1');

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 4, clientX: 500, clientY: 300 })
		);
		expect(state.selectedCaptureIds).toEqual(['g1']);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 4, clientX: 530, clientY: 300 })
		);
		expect(state.selectedCaptureIds).toEqual(['g1']);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 5, clientX: 500, clientY: 300 })
		);
		input.finishPointer(
			makePointerEvent('pointercancel', { pointerId: 5, clientX: 500, clientY: 300 })
		);
		expect(state.selectedCaptureIds).toEqual(['g1']);

		input.handlePointerDown(
			makePointerEvent('pointerdown', { pointerId: 6, clientX: 500, clientY: 300 })
		);
		input.finishPointer(
			makePointerEvent('pointerup', { pointerId: 6, clientX: 503, clientY: 302 })
		);
		expect(state.selectedCaptureIds).toEqual([]);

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
