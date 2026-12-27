import type { DocumentDragSession } from '../canvas-document-state.svelte.ts';
import type { SelectionSnapshot } from '../types.ts';
import {
	EMPTY_OVERLAY_STATE,
	type CanvasPointerGestureContext,
	type GestureHandler,
	type GestureSource
} from './types.ts';

export interface GroupDragGestureState {
	source: GestureSource;
	startWorld: { x: number; y: number };
	session: DocumentDragSession;
	toggleOnClick: { kind: 'capture' | 'image'; id: string } | null;
	priorSelection: SelectionSnapshot;
	moved: boolean;
}

export interface GroupDragStartInput {
	source: GestureSource;
	hit: { kind: 'capture' | 'image'; id: string };
	startWorld: { x: number; y: number };
	isMultiModifier: boolean;
}

function resolvePointerSelection(
	ctx: CanvasPointerGestureContext,
	hit: { kind: 'capture' | 'image'; id: string },
	isMultiModifier: boolean
): { kind: 'capture' | 'image'; id: string } | null {
	const isSelected =
		hit.kind === 'capture'
			? ctx.state.selectedCaptureSet.has(hit.id)
			: ctx.state.selectedImageSet.has(hit.id);

	if (isMultiModifier) {
		if (isSelected) return hit;
		if (hit.kind === 'capture') {
			ctx.state.addCaptureToSelection(hit.id);
		} else {
			ctx.state.addImageToSelection(hit.id);
		}
		return null;
	}

	if (!isSelected) {
		if (hit.kind === 'capture') {
			ctx.state.selectSingleCapture(hit.id);
		} else {
			ctx.state.selectSingleImage(hit.id);
		}
	}
	return null;
}

export const groupDragGestureHandler: GestureHandler<GroupDragGestureState, GroupDragStartInput> = {
	start(ctx, input) {
		const priorSelection: SelectionSnapshot = {
			selectedCaptureIds: [...ctx.state.selectedCaptureIds],
			selectedImageIds: [...ctx.state.selectedImageIds]
		};
		const toggleOnClick = resolvePointerSelection(ctx, input.hit, input.isMultiModifier);
		const activeCaptureSet = new Set(ctx.state.selectedCaptureIds);
		const activeImageSet = new Set(ctx.state.selectedImageIds);
		const groupsToMove = ctx.doc.captureGroups.filter((g) => activeCaptureSet.has(g.id));
		const imagesToMove = ctx.doc.images.filter((img) => activeImageSet.has(img.id));
		const session = ctx.doc.createDragSession({ groups: groupsToMove, images: imagesToMove });

		ctx.viewport.scheduleRender();
		return {
			source: input.source,
			startWorld: input.startWorld,
			session,
			toggleOnClick,
			priorSelection,
			moved: false
		};
	},

	move(ctx, state, _e, point) {
		const dx = point.wx - state.startWorld.x;
		const dy = point.wy - state.startWorld.y;
		if (!state.moved && Math.hypot(dx, dy) > 2 / ctx.state.camera.zoom) {
			state.moved = true;
		}
		if (!state.moved) return;
		ctx.doc.previewGroupDrag(state.session, dx, dy);
		ctx.viewport.scheduleRender();
	},

	finish(ctx, state) {
		if (!state.moved && state.toggleOnClick) {
			const { kind, id } = state.toggleOnClick;
			if (kind === 'capture') {
				ctx.state.removeCaptureFromSelection(id);
			} else {
				ctx.state.removeImageFromSelection(id);
			}
			ctx.viewport.scheduleRender();
			return;
		}
		if (!state.moved) return;
		if (ctx.doc.commitGroupDrag(state.session)) {
			ctx.persistence.schedulePersist();
		}
		ctx.viewport.scheduleRender();
	},

	cancel(ctx, state) {
		ctx.doc.cancelGroupDrag(state.session);
		ctx.state.setSelection(state.priorSelection);
		ctx.viewport.scheduleRender();
	},

	getOverlayState(state) {
		const { session } = state;
		const hasOffset = state.moved && (session.offsetX !== 0 || session.offsetY !== 0);
		if (!hasOffset) return EMPTY_OVERLAY_STATE;
		return {
			...EMPTY_OVERLAY_STATE,
			draggedStrokeOffset:
				session.origStrokes.length > 0
					? {
							strokeIds: session.draggedStrokeIds,
							dx: session.offsetX,
							dy: session.offsetY
						}
					: null,
			draggedImageOffset:
				session.imageItems.length > 0
					? {
							imageIds: session.draggedImageIds,
							dx: session.offsetX,
							dy: session.offsetY
						}
					: null
		};
	}
};
