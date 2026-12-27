import { describe, expect, it, vi } from 'vitest';
import {
	createMockWorkspaceRuntime,
	createTestCaptureGroup,
	createTestImage,
	createTestStroke
} from '../test-helpers.ts';
import { drawGestureHandler } from './draw.ts';
import { eraseGestureHandler } from './erase.ts';
import { groupDragGestureHandler } from './group-drag.ts';
import { marqueeGestureHandler } from './marquee.ts';
import { panGestureHandler } from './pan.ts';
import { selectionPressGestureHandler } from './selection-press.ts';
import { EMPTY_OVERLAY_STATE, type CanvasPointerGestureContext } from './types.ts';

function makeContext() {
	const base = createMockWorkspaceRuntime();
	const createCaptureFromRect = vi.fn(() => null);
	const toggleCapturePopover = vi.fn();
	const ctx: CanvasPointerGestureContext = {
		...base.runtime,
		createCaptureFromRect,
		toggleCapturePopover
	};
	return { ...base, ctx, createCaptureFromRect, toggleCapturePopover };
}

function makeEvent(overrides: Partial<PointerEvent> = {}): PointerEvent {
	return {
		pointerType: 'mouse',
		pressure: 0.5,
		timeStamp: 10,
		...overrides
	} as unknown as PointerEvent;
}

describe('gesture handlers', () => {
	it('panGestureHandler translates camera on move, persists on finish, and resets panning on cancel', () => {
		const { ctx, state, spies } = makeContext();
		state.setCamera({ x: 10, y: 20, zoom: 2 });

		const panState = panGestureHandler.start(ctx, { sx: 100, sy: 100 });
		expect(state.isPanning).toBe(true);
		expect(panGestureHandler.getOverlayState(panState)).toBe(EMPTY_OVERLAY_STATE);

		panGestureHandler.move(ctx, panState, makeEvent(), { sx: 140, sy: 80, wx: 0, wy: 0 });
		expect(state.camera).toEqual({ x: -10, y: 30, zoom: 2 });

		panGestureHandler.finish(ctx, panState, makeEvent(), { sx: 140, sy: 80, wx: 0, wy: 0 });
		expect(state.isPanning).toBe(false);
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);

		const panCancelState = panGestureHandler.start(ctx, { sx: 0, sy: 0 });
		expect(state.isPanning).toBe(true);
		panGestureHandler.cancel(ctx, panCancelState);
		expect(state.isPanning).toBe(false);
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);
	});

	it('drawGestureHandler accumulates points, exposes activeStroke, and commits on finish', () => {
		const { ctx, doc, spies } = makeContext();
		const drawState = drawGestureHandler.start(ctx, {
			wx: 10,
			wy: 20,
			event: makeEvent({ timeStamp: 1 })
		});
		expect(drawGestureHandler.getOverlayState(drawState).activeStroke).toBe(drawState.stroke);

		drawGestureHandler.move(ctx, drawState, makeEvent({ timeStamp: 20 }), {
			sx: 60,
			sy: 40,
			wx: 60,
			wy: 40
		});
		drawGestureHandler.finish(ctx, drawState, makeEvent({ timeStamp: 40 }), {
			sx: 60,
			sy: 40,
			wx: 60,
			wy: 40
		});

		expect(doc.strokeCount).toBe(1);
		expect(doc.undoCount).toBe(1);
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);
	});

	it('eraseGestureHandler erases strokes across start/move with a single undo snapshot', () => {
		const { ctx, doc } = makeContext();
		doc.setStrokes([createTestStroke('s1', 10, 10), createTestStroke('s2', 200, 200)]);

		const eraseState = eraseGestureHandler.start(ctx, { wx: 12, wy: 12 });
		expect(doc.strokeCount).toBe(1);
		expect(doc.undoCount).toBe(1);

		eraseGestureHandler.move(ctx, eraseState, makeEvent(), { sx: 202, sy: 202, wx: 202, wy: 202 });
		expect(doc.strokeCount).toBe(0);
		expect(doc.undoCount).toBe(1);
		expect(eraseGestureHandler.getOverlayState(eraseState)).toBe(EMPTY_OVERLAY_STATE);
	});

	it('marqueeGestureHandler normalizes rect and delegates capture creation or hit selection on finish', () => {
		const { ctx, doc, state, createCaptureFromRect } = makeContext();
		doc.addImage(createTestImage('img-1', 0, 0, { width: 50, height: 50 }));

		const marqueeState = marqueeGestureHandler.start(ctx, { wx: 100, wy: 100 });
		marqueeGestureHandler.move(ctx, marqueeState, makeEvent(), { sx: 20, sy: 30, wx: 20, wy: 30 });
		expect(marqueeGestureHandler.getOverlayState(marqueeState).selectionRect).toEqual({
			x: 20,
			y: 30,
			width: 80,
			height: 70
		});

		marqueeGestureHandler.finish(ctx, marqueeState, makeEvent(), {
			sx: 20,
			sy: 30,
			wx: 20,
			wy: 30
		});
		expect(createCaptureFromRect).toHaveBeenCalledWith(
			{ x: 20, y: 30, width: 80, height: 70 },
			{ animateFrom: { x: 20, y: 30, width: 80, height: 70 } }
		);

		const tapState = marqueeGestureHandler.start(ctx, { wx: 10, wy: 10 });
		marqueeGestureHandler.finish(ctx, tapState, makeEvent(), { sx: 10, sy: 10, wx: 10, wy: 10 });
		expect(state.selectedImageIds).toEqual(['img-1']);
	});

	it('groupDragGestureHandler previews, commits, toggles on modifier click, and restores on cancel', () => {
		const { ctx, doc, state, spies } = makeContext();
		const g1 = createTestCaptureGroup('g1', 50, 50);
		doc.addCaptureGroup(g1);

		const dragState = groupDragGestureHandler.start(ctx, {
			source: 'canvas',
			hit: { kind: 'capture', id: 'g1' },
			startWorld: { x: 60, y: 60 },
			isMultiModifier: false
		});
		expect(state.selectedCaptureIds).toEqual(['g1']);

		groupDragGestureHandler.move(ctx, dragState, makeEvent(), { sx: 90, sy: 80, wx: 90, wy: 80 });
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 80, y: 70 });

		groupDragGestureHandler.cancel(ctx, dragState);
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 50, y: 50 });

		const commitState = groupDragGestureHandler.start(ctx, {
			source: 'handle',
			hit: { kind: 'capture', id: 'g1' },
			startWorld: { x: 60, y: 60 },
			isMultiModifier: false
		});
		groupDragGestureHandler.move(ctx, commitState, makeEvent(), {
			sx: 100,
			sy: 90,
			wx: 100,
			wy: 90
		});
		groupDragGestureHandler.finish(ctx, commitState, makeEvent(), {
			sx: 100,
			sy: 90,
			wx: 100,
			wy: 90
		});
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 90, y: 80 });
		expect(spies.schedulePersist).toHaveBeenCalledTimes(1);

		const toggleState = groupDragGestureHandler.start(ctx, {
			source: 'canvas',
			hit: { kind: 'capture', id: 'g1' },
			startWorld: { x: 95, y: 85 },
			isMultiModifier: true
		});
		groupDragGestureHandler.finish(ctx, toggleState, makeEvent(), {
			sx: 95,
			sy: 85,
			wx: 95,
			wy: 85
		});
		expect(state.selectedCaptureIds).toEqual([]);
	});

	it('selectionPressGestureHandler clears selection only within the click threshold', () => {
		const { ctx, state } = makeContext();
		state.selectSingleCapture('g1');

		const pressFar = selectionPressGestureHandler.start(ctx, { sx: 10, sy: 10 });
		selectionPressGestureHandler.finish(ctx, pressFar, makeEvent(), {
			sx: 40,
			sy: 10,
			wx: 40,
			wy: 10
		});
		expect(state.selectedCaptureIds).toEqual(['g1']);

		const pressNear = selectionPressGestureHandler.start(ctx, { sx: 10, sy: 10 });
		selectionPressGestureHandler.finish(ctx, pressNear, makeEvent(), {
			sx: 12,
			sy: 12,
			wx: 12,
			wy: 12
		});
		expect(state.selectedCaptureIds).toEqual([]);
	});
});
