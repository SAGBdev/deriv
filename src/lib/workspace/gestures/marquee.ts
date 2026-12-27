import { normalizeRect } from '#lib/canvas/geometry.ts';
import type { Rect } from '#lib/canvas/types.ts';
import { findCaptureGroupAt, findImageAt } from '../canvas-hit-testing.ts';
import { MIN_CAPTURE_SIZE } from '../types.ts';
import { EMPTY_OVERLAY_STATE, type GestureHandler } from './types.ts';

export interface MarqueeGestureState {
	start: { x: number; y: number };
	rect: Rect;
}

export interface MarqueeStartInput {
	wx: number;
	wy: number;
}

export const marqueeGestureHandler: GestureHandler<MarqueeGestureState, MarqueeStartInput> = {
	start(ctx, input) {
		ctx.state.setDraftCaptureRect(null);
		ctx.viewport.scheduleRender();
		return {
			start: { x: input.wx, y: input.wy },
			rect: { x: input.wx, y: input.wy, width: 0, height: 0 }
		};
	},

	move(ctx, state, _e, point) {
		state.rect = normalizeRect(state.start.x, state.start.y, point.wx, point.wy);
		ctx.viewport.scheduleRender();
	},

	finish(ctx, state) {
		const finalRect = state.rect;
		ctx.viewport.scheduleRender();

		if (finalRect.width >= MIN_CAPTURE_SIZE && finalRect.height >= MIN_CAPTURE_SIZE) {
			ctx.createCaptureFromRect(finalRect, { animateFrom: finalRect });
			return;
		}

		const captureHit = findCaptureGroupAt(ctx.doc.captureGroups, finalRect.x, finalRect.y);
		if (captureHit) {
			ctx.state.selectSingleCapture(captureHit.id);
		} else {
			const imageHit = findImageAt(ctx.doc.images, finalRect.x, finalRect.y);
			if (imageHit) {
				ctx.state.selectSingleImage(imageHit.id);
			} else {
				ctx.state.clearSelection();
			}
		}
		ctx.viewport.scheduleRender();
	},

	cancel(ctx) {
		ctx.viewport.scheduleRender();
	},

	getOverlayState(state) {
		return {
			...EMPTY_OVERLAY_STATE,
			selectionRect: state.rect
		};
	}
};
