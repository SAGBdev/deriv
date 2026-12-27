import { findCaptureGroupAt, findImageAt } from './canvas-hit-testing.ts';
import { drawGestureHandler } from './gestures/draw.ts';
import { eraseGestureHandler } from './gestures/erase.ts';
import { groupDragGestureHandler } from './gestures/group-drag.ts';
import { marqueeGestureHandler } from './gestures/marquee.ts';
import { panGestureHandler } from './gestures/pan.ts';
import { selectionPressGestureHandler } from './gestures/selection-press.ts';
import {
	EMPTY_OVERLAY_STATE,
	getCanvasPoint,
	tryReleasePointerCapture,
	trySetPointerCapture,
	type CanvasPoint,
	type CanvasPointerGestureContext,
	type GestureHandler,
	type GestureSource,
	type PointerRenderOverlayState
} from './gestures/types.ts';
import type { CanvasImage, CaptureGroup } from './types.ts';

export type { CanvasPointerGestureContext, PointerRenderOverlayState } from './gestures/types.ts';

type GestureKind = 'pan' | 'draw' | 'erase' | 'marquee' | 'group-drag' | 'selection-press';

interface BoundGesture {
	readonly kind: GestureKind;
	readonly pointerId: number;
	readonly captureTarget: Element | null;
	readonly source?: GestureSource;
	readonly move: (e: PointerEvent, point: CanvasPoint) => void;
	readonly finish: (e: PointerEvent, point: CanvasPoint) => void;
	readonly cancel: () => void;
	readonly getOverlayState: () => PointerRenderOverlayState;
	readonly didMove?: () => boolean;
}

export class CanvasInputStateMachine {
	private activeGesture: BoundGesture | null = null;
	private lastHandleDragMoved = false;
	private readonly ctx: CanvasPointerGestureContext;

	constructor(ctx: CanvasPointerGestureContext) {
		this.ctx = ctx;
	}

	private get state() {
		return this.ctx.state;
	}

	getRenderOverlayState(): PointerRenderOverlayState {
		return this.activeGesture?.getOverlayState() ?? EMPTY_OVERLAY_STATE;
	}

	resetTransientState(): void {
		const gesture = this.releaseActiveGesture();
		if (gesture?.kind === 'pan' || this.state.isPanning) this.state.setPanning(false);
		this.lastHandleDragMoved = false;
	}

	hasActiveGesture(): boolean {
		return this.activeGesture !== null;
	}

	cancelActiveGesture(): boolean {
		const gesture = this.releaseActiveGesture();
		if (!gesture) return false;
		if (gesture.kind === 'group-drag' && gesture.source === 'handle') {
			this.lastHandleDragMoved = false;
		}
		gesture.cancel();
		return true;
	}

	consumeLastHandleDragMoved = (): boolean => {
		const moved = this.lastHandleDragMoved;
		this.lastHandleDragMoved = false;
		return moved;
	};

	private beginGesture<TState, TInput>(
		kind: GestureKind,
		pointerId: number,
		captureTarget: Element | null,
		handler: GestureHandler<TState, TInput>,
		input: TInput,
		meta?: { source?: GestureSource; didMove?: (s: TState) => boolean }
	): void {
		const gs = handler.start(this.ctx, input);
		this.activeGesture = {
			kind,
			pointerId,
			captureTarget,
			source: meta?.source,
			move: (e, pt) => handler.move(this.ctx, gs, e, pt),
			finish: (e, pt) => handler.finish(this.ctx, gs, e, pt),
			cancel: () => handler.cancel(this.ctx, gs),
			getOverlayState: () => handler.getOverlayState(gs),
			didMove: meta?.didMove ? () => meta.didMove!(gs) : undefined
		};
		trySetPointerCapture(captureTarget, pointerId);
	}

	private releaseActiveGesture(): BoundGesture | null {
		const gesture = this.activeGesture;
		this.activeGesture = null;
		if (gesture) tryReleasePointerCapture(gesture.captureTarget, gesture.pointerId);
		return gesture;
	}

	private findHit(wx: number, wy: number): { kind: 'capture' | 'image'; id: string } | null {
		const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
		if (captureHit) return { kind: 'capture', id: captureHit.id };
		const imageHit = findImageAt(this.ctx.doc.images, wx, wy);
		return imageHit ? { kind: 'image', id: imageHit.id } : null;
	}

	private updateHoverTargets(e: PointerEvent): void {
		if (this.state.effectiveMode !== 'select') {
			if (this.state.clearHoverTargets()) this.ctx.viewport.scheduleRender();
			return;
		}
		const { wx, wy } = getCanvasPoint(this.ctx, e);
		const hit = this.findHit(wx, wy);
		const changed = this.state.setHoverTargets({
			captureId: hit?.kind === 'capture' ? hit.id : null,
			imageId: hit?.kind === 'image' ? hit.id : null
		});
		if (changed) this.ctx.viewport.scheduleRender();
	}

	private startEntityHandleDrag(e: PointerEvent, hit: { kind: 'capture' | 'image'; id: string }) {
		if (e.button !== 0 || this.activeGesture !== null) return;
		e.stopPropagation();
		this.lastHandleDragMoved = false;
		this.ctx.viewport.refreshCanvasRect();
		const { wx, wy } = getCanvasPoint(this.ctx, e);
		const target =
			typeof HTMLElement !== 'undefined' && e.currentTarget instanceof HTMLElement
				? e.currentTarget
				: null;
		this.beginGesture(
			'group-drag',
			e.pointerId,
			target,
			groupDragGestureHandler,
			{ source: 'handle', hit, startWorld: { x: wx, y: wy }, isMultiModifier: false },
			{ source: 'handle', didMove: (s) => s.moved }
		);
	}

	private isActiveHandleDrag(pointerId: number): BoundGesture | null {
		const g = this.activeGesture;
		return g && g.kind === 'group-drag' && g.source === 'handle' && g.pointerId === pointerId
			? g
			: null;
	}

	startHandleDrag = (e: PointerEvent, group: CaptureGroup): void => {
		this.startEntityHandleDrag(e, { kind: 'capture', id: group.id });
	};

	startImageHandleDrag = (e: PointerEvent, image: CanvasImage): void => {
		this.startEntityHandleDrag(e, { kind: 'image', id: image.id });
	};

	moveHandleDrag = (e: PointerEvent): void => {
		this.isActiveHandleDrag(e.pointerId)?.move(e, getCanvasPoint(this.ctx, e));
	};

	finishHandleDrag = (e: PointerEvent): void => {
		if (this.isActiveHandleDrag(e.pointerId)) this.finishPointer(e);
	};

	handleCanvasDblClick = (e: MouseEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;
		const effectiveMode = this.state.effectiveMode;
		if (effectiveMode !== 'select' && effectiveMode !== 'capture' && !e.ctrlKey && !e.metaKey) {
			return;
		}
		const { wx, wy } = getCanvasPoint(this.ctx, e);
		const hit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
		if (hit) this.ctx.toggleCapturePopover(hit.id);
	};

	handlePopoverDblClick = (e: MouseEvent, group: CaptureGroup): void => {
		if (
			typeof Element !== 'undefined' &&
			e.target instanceof Element &&
			e.target.closest('button, a, input, textarea, select, label')
		) {
			return;
		}
		this.ctx.toggleCapturePopover(group.id);
	};

	handlePointerDown = (e: PointerEvent): void => {
		if (!this.ctx.viewport.hasCanvas() || this.activeGesture !== null) return;
		const shouldPan = e.button === 1 || this.state.spacePressed;
		if (!shouldPan && e.button !== 0) return;

		this.ctx.viewport.refreshCanvasRect();
		const { sx, sy, wx, wy } = getCanvasPoint(this.ctx, e);
		const target = this.ctx.viewport.canvas;

		if (shouldPan) {
			this.beginGesture('pan', e.pointerId, target, panGestureHandler, { sx, sy });
		} else if (this.state.mode === 'select' || e.ctrlKey || e.metaKey) {
			const isMultiModifier = e.ctrlKey || e.metaKey || e.shiftKey;
			const hit = this.findHit(wx, wy);
			if (hit) {
				this.beginGesture(
					'group-drag',
					e.pointerId,
					target,
					groupDragGestureHandler,
					{ source: 'canvas', hit, startWorld: { x: wx, y: wy }, isMultiModifier },
					{ source: 'canvas', didMove: (s) => s.moved }
				);
			} else if (!isMultiModifier) {
				this.beginGesture('selection-press', e.pointerId, target, selectionPressGestureHandler, {
					sx,
					sy
				});
			}
		} else if (this.state.mode === 'write') {
			this.beginGesture('draw', e.pointerId, target, drawGestureHandler, { wx, wy, event: e });
		} else if (this.state.mode === 'erase') {
			this.beginGesture('erase', e.pointerId, target, eraseGestureHandler, { wx, wy });
		} else {
			this.beginGesture('marquee', e.pointerId, target, marqueeGestureHandler, { wx, wy });
		}
	};

	handlePointerMove = (e: PointerEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;
		if (!this.activeGesture) return this.updateHoverTargets(e);
		if (this.activeGesture.pointerId !== e.pointerId) return;
		this.activeGesture.move(e, getCanvasPoint(this.ctx, e));
	};

	finishPointer = (e: PointerEvent): void => {
		if (!this.activeGesture || this.activeGesture.pointerId !== e.pointerId) return;
		const isDiscretePress = this.activeGesture.kind === 'selection-press';
		if (e.type === 'pointercancel' || (isDiscretePress && e.type === 'lostpointercapture')) {
			this.cancelActiveGesture();
			return;
		}
		const gesture = this.releaseActiveGesture();
		if (!gesture) return;
		if (gesture.kind === 'group-drag' && gesture.source === 'handle') {
			this.lastHandleDragMoved = gesture.didMove?.() ?? false;
		}
		gesture.finish(e, getCanvasPoint(this.ctx, e));
	};
}
