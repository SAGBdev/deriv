import { screenToWorld } from '#lib/canvas/camera.ts';
import type { Rect, Stroke } from '#lib/canvas/types.ts';
import type { CaptureGroup } from '../types.ts';
import type { WorkspaceRuntime } from '../workspace-runtime.ts';

export type GestureSource = 'canvas' | 'handle';

export interface CanvasPoint {
	sx: number;
	sy: number;
	wx: number;
	wy: number;
}

export interface PointerRenderOverlayState {
	activeStroke: Stroke | null;
	selectionRect: Rect | null;
	draggedStrokeOffset: { strokeIds: ReadonlySet<string>; dx: number; dy: number } | null;
	draggedImageOffset: { imageIds: ReadonlySet<string>; dx: number; dy: number } | null;
}

export const EMPTY_OVERLAY_STATE: PointerRenderOverlayState = {
	activeStroke: null,
	selectionRect: null,
	draggedStrokeOffset: null,
	draggedImageOffset: null
};

export interface CanvasPointerGestureContext extends Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'persistence' | 'announce'
> {
	createCaptureFromRect: (
		rect: Rect,
		options?: { animateFrom?: Rect | null; announceMessage?: string }
	) => CaptureGroup | null;
	toggleCapturePopover: (id: string) => void;
}

export interface GestureHandler<TState, TStartInput> {
	start(ctx: CanvasPointerGestureContext, input: TStartInput): TState;
	move(ctx: CanvasPointerGestureContext, state: TState, e: PointerEvent, point: CanvasPoint): void;
	finish(
		ctx: CanvasPointerGestureContext,
		state: TState,
		e: PointerEvent,
		point: CanvasPoint
	): void;
	cancel(ctx: CanvasPointerGestureContext, state: TState): void;
	getOverlayState(state: TState): PointerRenderOverlayState;
}

export function getCanvasPoint(
	ctx: CanvasPointerGestureContext,
	e: { clientX: number; clientY: number }
): CanvasPoint {
	const rect = ctx.viewport.getCanvasRect();
	const sx = e.clientX - rect.left;
	const sy = e.clientY - rect.top;
	const world = screenToWorld(sx, sy, ctx.state.camera);
	return { sx, sy, wx: world.x, wy: world.y };
}

export function trySetPointerCapture(target: Element | null, pointerId: number): void {
	try {
		if (target && typeof target.setPointerCapture === 'function') {
			target.setPointerCapture(pointerId);
		}
	} catch {
		// Ignore synthetic PointerEvents without an active pointer
	}
}

export function tryReleasePointerCapture(target: Element | null, pointerId: number): void {
	try {
		if (
			target &&
			typeof target.hasPointerCapture === 'function' &&
			target.hasPointerCapture(pointerId)
		) {
			target.releasePointerCapture(pointerId);
		}
	} catch {
		// Ignore synthetic PointerEvents without an active pointer
	}
}
