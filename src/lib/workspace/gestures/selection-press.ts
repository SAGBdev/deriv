import { MIN_CAPTURE_SIZE } from '../types.ts';
import { EMPTY_OVERLAY_STATE, type GestureHandler } from './types.ts';

const CLICK_MOVE_THRESHOLD_PX = MIN_CAPTURE_SIZE;

export interface SelectionPressGestureState {
	startScreen: { x: number; y: number };
}

export interface SelectionPressStartInput {
	sx: number;
	sy: number;
}

export const selectionPressGestureHandler: GestureHandler<
	SelectionPressGestureState,
	SelectionPressStartInput
> = {
	start(_ctx, input) {
		return { startScreen: { x: input.sx, y: input.sy } };
	},

	move() {
		// No visual change while pending a discrete empty-canvas click.
	},

	finish(ctx, state, _e, point) {
		const movedDistance = Math.hypot(
			point.sx - state.startScreen.x,
			point.sy - state.startScreen.y
		);
		if (movedDistance <= CLICK_MOVE_THRESHOLD_PX) {
			ctx.state.clearSelection();
			ctx.viewport.scheduleRender();
		}
	},

	cancel() {
		// Leave existing selection intact on pointercancel or Escape.
	},

	getOverlayState() {
		return EMPTY_OVERLAY_STATE;
	}
};
