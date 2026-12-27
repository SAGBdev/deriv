import { EMPTY_OVERLAY_STATE, type GestureHandler } from './types.ts';

export interface PanGestureState {
	lastScreen: { x: number; y: number };
}

export interface PanStartInput {
	sx: number;
	sy: number;
}

export const panGestureHandler: GestureHandler<PanGestureState, PanStartInput> = {
	start(ctx, input) {
		ctx.state.setPanning(true);
		return { lastScreen: { x: input.sx, y: input.sy } };
	},

	move(ctx, state, _e, point) {
		const dx = point.sx - state.lastScreen.x;
		const dy = point.sy - state.lastScreen.y;
		const camera = ctx.state.camera;
		ctx.state.setCamera({
			...camera,
			x: camera.x - dx / camera.zoom,
			y: camera.y - dy / camera.zoom
		});
		state.lastScreen = { x: point.sx, y: point.sy };
		ctx.viewport.scheduleRender();
	},

	finish(ctx) {
		ctx.state.setPanning(false);
		ctx.persistence.schedulePersist();
	},

	cancel(ctx) {
		ctx.state.setPanning(false);
	},

	getOverlayState() {
		return EMPTY_OVERLAY_STATE;
	}
};
