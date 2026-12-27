import { pointNearStroke } from '#lib/canvas/geometry.ts';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	EMPTY_OVERLAY_STATE,
	type CanvasPointerGestureContext,
	type GestureHandler
} from './types.ts';

const ERASER_SCREEN_RADIUS = 12;

export interface EraseGestureState {
	snapshotTaken: boolean;
}

export interface EraseStartInput {
	wx: number;
	wy: number;
}

function eraseAt(
	ctx: CanvasPointerGestureContext,
	state: EraseGestureState,
	wx: number,
	wy: number
): void {
	const worldRadius = ERASER_SCREEN_RADIUS / ctx.state.camera.zoom;
	const remaining: Stroke[] = [];
	let erasedAny = false;
	for (const s of ctx.doc.strokes) {
		if (pointNearStroke(wx, wy, s, worldRadius)) {
			erasedAny = true;
		} else {
			remaining.push(s);
		}
	}
	if (!erasedAny) return;

	if (!state.snapshotTaken) {
		ctx.doc.pushUndoSnapshot();
		state.snapshotTaken = true;
	}
	ctx.doc.setStrokes(remaining, true);
	ctx.viewport.scheduleRender();
	ctx.persistence.schedulePersist();
}

export const eraseGestureHandler: GestureHandler<EraseGestureState, EraseStartInput> = {
	start(ctx, input) {
		const state: EraseGestureState = { snapshotTaken: false };
		eraseAt(ctx, state, input.wx, input.wy);
		return state;
	},

	move(ctx, state, _e, point) {
		eraseAt(ctx, state, point.wx, point.wy);
	},

	finish() {
		// Erasing is applied incrementally during start/move.
	},

	cancel() {
		// Keep already-applied undo snapshot so erased strokes remain undoable.
	},

	getOverlayState() {
		return EMPTY_OVERLAY_STATE;
	}
};
