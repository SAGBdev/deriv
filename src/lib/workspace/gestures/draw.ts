import { computeBounds } from '#lib/canvas/geometry.ts';
import { StrokeSmoother } from '#lib/canvas/smoother.ts';
import type { Point, Stroke } from '#lib/canvas/types.ts';
import { EMPTY_OVERLAY_STATE, getCanvasPoint, type GestureHandler } from './types.ts';

const STROKE_COLOR = '#171614';
const MIN_STROKE_SCREEN_SPACING = 1.5;

export interface DrawGestureState {
	stroke: Stroke;
	smoother: StrokeSmoother;
}

export interface DrawStartInput {
	wx: number;
	wy: number;
	event: PointerEvent;
}

function getPressure(e: { pointerType?: string; pressure?: number }): number {
	if (e.pointerType === 'pen' && e.pressure !== undefined && e.pressure > 0) {
		return e.pressure;
	}
	return 0.5;
}

export const drawGestureHandler: GestureHandler<DrawGestureState, DrawStartInput> = {
	start(ctx, input) {
		const pt: Point = { x: input.wx, y: input.wy, pressure: getPressure(input.event) };
		const smoother = new StrokeSmoother();
		const initialPoints = smoother.start(pt, input.event.timeStamp);
		const penWidth = ctx.state.penWidth;
		const state: DrawGestureState = {
			smoother,
			stroke: {
				id: crypto.randomUUID(),
				points: initialPoints,
				bounds: computeBounds(initialPoints, penWidth),
				color: STROKE_COLOR,
				baseWidth: penWidth
			}
		};
		ctx.viewport.scheduleRender();
		return state;
	},

	move(ctx, state, e, point) {
		const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
		const samples = coalesced.length > 0 ? coalesced : [e];
		const minSpacing = MIN_STROKE_SCREEN_SPACING / ctx.state.camera.zoom;
		let added = false;

		for (const sample of samples) {
			const pos = sample === e ? point : getCanvasPoint(ctx, sample);
			const modeled = state.smoother.update(
				{ x: pos.wx, y: pos.wy, pressure: getPressure(sample) },
				sample.timeStamp,
				minSpacing
			);
			if (modeled.length > 0) {
				state.stroke.points.push(...modeled);
				added = true;
			}
		}

		if (added) {
			ctx.viewport.scheduleRender();
		}
	},

	finish(ctx, state) {
		const tail = state.smoother.finish(MIN_STROKE_SCREEN_SPACING / ctx.state.camera.zoom);
		if (tail.length > 0) {
			state.stroke.points.push(...tail);
		}
		ctx.doc.pushUndoSnapshot();
		state.stroke.bounds = computeBounds(state.stroke.points, state.stroke.baseWidth);
		ctx.doc.addStroke(state.stroke);
		ctx.viewport.scheduleRender();
		ctx.persistence.schedulePersist();
	},

	cancel(ctx) {
		ctx.viewport.scheduleRender();
	},

	getOverlayState(state) {
		return {
			...EMPTY_OVERLAY_STATE,
			activeStroke: state.stroke
		};
	}
};
