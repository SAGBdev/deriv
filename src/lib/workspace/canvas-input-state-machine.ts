import { screenToWorld } from '#lib/canvas/camera.ts';
import { computeBounds, normalizeRect, pointNearStroke } from '#lib/canvas/geometry.ts';
import { StrokeSmoother } from '#lib/canvas/smoother.ts';
import type { Point, Rect, Stroke } from '#lib/canvas/types.ts';
import { findCaptureGroupAt, findImageAt, findLinkAt } from './canvas-hit-testing.ts';
import type { StorageSlice } from './storage.ts';
import {
	MIN_CAPTURE_SIZE,
	type CanvasImage,
	type CaptureGroup,
	type GroupDragState,
	type LinkDragState,
	type SelectionSnapshot
} from './types.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

const STROKE_COLOR = '#171614';
const ERASER_SCREEN_RADIUS = 12;
const MIN_STROKE_SCREEN_SPACING = 1.5;
const MIN_LINK_DRAG_SCREEN_DISTANCE = 4;
const CLICK_MOVE_THRESHOLD_PX = MIN_CAPTURE_SIZE;

type GestureSource = 'canvas' | 'handle';

interface BaseActiveGesture {
	pointerId: number;
	captureTarget: Element | null;
}

type PanGesture = BaseActiveGesture & {
	kind: 'pan';
	lastScreen: { x: number; y: number };
};

type DrawGesture = BaseActiveGesture & {
	kind: 'draw';
	stroke: Stroke;
	smoother: StrokeSmoother;
};

type EraseGesture = BaseActiveGesture & {
	kind: 'erase';
	snapshotTaken: boolean;
};

type MarqueeGesture = BaseActiveGesture & {
	kind: 'marquee';
	start: { x: number; y: number };
	rect: Rect;
};

type GroupDragGesture = BaseActiveGesture & {
	kind: 'group-drag';
	drag: GroupDragState;
	source: GestureSource;
};

type LinkDragGesture = BaseActiveGesture & {
	kind: 'link-drag';
	drag: LinkDragState;
	source: GestureSource;
	startScreen: { x: number; y: number } | null;
};

type LinkPickerPressGesture = BaseActiveGesture & {
	kind: 'link-picker-press';
	fromId: string;
	targetCaptureId: string | null;
	startScreen: { x: number; y: number };
};

type SelectionPressGesture = BaseActiveGesture & {
	kind: 'selection-press';
	target: { kind: 'link'; id: string } | { kind: 'clear' };
	startScreen: { x: number; y: number };
};

type ActiveGesture =
	| { kind: 'idle' }
	| PanGesture
	| DrawGesture
	| EraseGesture
	| MarqueeGesture
	| GroupDragGesture
	| LinkDragGesture
	| LinkPickerPressGesture
	| SelectionPressGesture;

export interface PointerRenderOverlayState {
	activeStroke: Stroke | null;
	linkDrag: LinkDragState | null;
	selectionRect: Rect | null;
	draggedStrokeOffset: { strokeIds: ReadonlySet<string>; dx: number; dy: number } | null;
	draggedImageOffset: { imageIds: ReadonlySet<string>; dx: number; dy: number } | null;
}

export interface CanvasPointerGestureContext extends Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'persistence' | 'announce'
> {
	createCaptureFromRect: (
		rect: Rect,
		options?: { animateFrom?: Rect | null; announceMessage?: string }
	) => CaptureGroup | null;
	createLink: (fromId: string, toId: string, label?: string) => boolean;
	completeLinkSelection: (toId: string) => boolean;
	cancelLinkPicker: (announceCancel?: boolean) => void;
	toggleCapturePopover: (id: string) => void;
	flushSync?: (fn: () => void) => void;
}

function getElementCaptureTarget(target: EventTarget | null): Element | null {
	return typeof HTMLElement !== 'undefined' && target instanceof HTMLElement ? target : null;
}

function trySetPointerCapture(target: Element | null, pointerId: number): void {
	try {
		if (target && typeof target.setPointerCapture === 'function') {
			target.setPointerCapture(pointerId);
		}
	} catch {
		// Ignore synthetic PointerEvents without an active pointer
	}
}

function tryReleasePointerCapture(target: Element | null, pointerId: number): void {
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

function getPressure(e: { pointerType?: string; pressure?: number }): number {
	if (e.pointerType === 'pen' && e.pressure !== undefined && e.pressure > 0) {
		return e.pressure;
	}
	return 0.5;
}

export class CanvasInputStateMachine {
	private activeGesture: ActiveGesture = { kind: 'idle' };
	private lastHandleDragMoved = false;
	private lastLinkDragMoved = false;

	private readonly ctx: CanvasPointerGestureContext;

	constructor(ctx: CanvasPointerGestureContext) {
		this.ctx = ctx;
	}

	private get state() {
		return this.ctx.state;
	}

	getRenderOverlayState(): PointerRenderOverlayState {
		switch (this.activeGesture.kind) {
			case 'draw':
				return {
					activeStroke: this.activeGesture.stroke,
					linkDrag: null,
					selectionRect: null,
					draggedStrokeOffset: null,
					draggedImageOffset: null
				};
			case 'link-drag':
				return {
					activeStroke: null,
					linkDrag: this.activeGesture.drag,
					selectionRect: null,
					draggedStrokeOffset: null,
					draggedImageOffset: null
				};
			case 'marquee':
				return {
					activeStroke: null,
					linkDrag: null,
					selectionRect: this.activeGesture.rect,
					draggedStrokeOffset: null,
					draggedImageOffset: null
				};
			case 'group-drag': {
				const { drag } = this.activeGesture;
				const hasOffset = drag.moved && (drag.offsetX !== 0 || drag.offsetY !== 0);
				return {
					activeStroke: null,
					linkDrag: null,
					selectionRect: null,
					draggedStrokeOffset:
						hasOffset && drag.origStrokes.length > 0
							? {
									strokeIds: drag.draggedStrokeIds,
									dx: drag.offsetX,
									dy: drag.offsetY
								}
							: null,
					draggedImageOffset:
						hasOffset && drag.imageItems.length > 0
							? {
									imageIds: drag.draggedImageIds,
									dx: drag.offsetX,
									dy: drag.offsetY
								}
							: null
				};
			}
			case 'idle':
			case 'pan':
			case 'erase':
			case 'link-picker-press':
			case 'selection-press':
				return {
					activeStroke: null,
					linkDrag: null,
					selectionRect: null,
					draggedStrokeOffset: null,
					draggedImageOffset: null
				};
		}
	}

	resetTransientState(): void {
		const gesture = this.releaseActiveGesture();
		if (gesture.kind === 'group-drag') {
			this.ctx.doc.unfreezeChains();
		}
		if (gesture.kind === 'pan' || this.state.isPanning) {
			this.state.setPanning(false);
		}
		this.lastHandleDragMoved = false;
		this.lastLinkDragMoved = false;
	}

	cancelActiveGesture(): boolean {
		const gesture = this.releaseActiveGesture();
		switch (gesture.kind) {
			case 'idle':
				return false;
			case 'group-drag':
				if (gesture.source === 'handle') {
					this.lastHandleDragMoved = false;
				}
				this.cancelGroupDragState(gesture.drag);
				return true;
			case 'link-drag':
				if (gesture.source === 'handle') {
					this.lastLinkDragMoved = false;
				}
				this.ctx.viewport.scheduleRender();
				return true;
			case 'marquee':
			case 'draw':
				this.ctx.viewport.scheduleRender();
				return true;
			case 'pan':
				this.state.setPanning(false);
				return true;
			case 'erase':
				// Keep already-applied undo snapshot so erased strokes remain undoable.
				return true;
			case 'link-picker-press':
			case 'selection-press':
				return true;
		}
	}

	consumeLastHandleDragMoved = (): boolean => {
		const moved = this.lastHandleDragMoved;
		this.lastHandleDragMoved = false;
		return moved;
	};

	consumeLastLinkDragMoved = (): boolean => {
		const moved = this.lastLinkDragMoved;
		this.lastLinkDragMoved = false;
		return moved;
	};

	private beginGesture(gesture: Exclude<ActiveGesture, { kind: 'idle' }>): void {
		this.activeGesture = gesture;
		trySetPointerCapture(gesture.captureTarget, gesture.pointerId);
	}

	private releaseActiveGesture(): ActiveGesture {
		const gesture = this.activeGesture;
		this.activeGesture = { kind: 'idle' };
		if (gesture.kind !== 'idle') {
			tryReleasePointerCapture(gesture.captureTarget, gesture.pointerId);
		}
		return gesture;
	}

	private getCanvasPoint(e: { clientX: number; clientY: number }): {
		sx: number;
		sy: number;
		wx: number;
		wy: number;
	} {
		const rect = this.ctx.viewport.getCanvasRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const world = screenToWorld(sx, sy, this.state.camera);
		return { sx, sy, wx: world.x, wy: world.y };
	}

	private eraseAt(gesture: EraseGesture, wx: number, wy: number): void {
		const worldRadius = ERASER_SCREEN_RADIUS / this.state.camera.zoom;
		const remaining: Stroke[] = [];
		const erasedIds: string[] = [];
		for (const s of this.ctx.doc.strokes) {
			if (pointNearStroke(wx, wy, s, worldRadius)) {
				erasedIds.push(s.id);
			} else {
				remaining.push(s);
			}
		}
		if (erasedIds.length === 0) return;

		if (!gesture.snapshotTaken) {
			this.ctx.doc.pushUndoSnapshot();
			gesture.snapshotTaken = true;
		}
		this.ctx.doc.setStrokes(remaining, true);
		this.ctx.persistence.markStrokesDeleted(erasedIds);
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('strokes');
	}

	private commitActiveStroke(gesture: DrawGesture): void {
		const tail = gesture.smoother.finish(MIN_STROKE_SCREEN_SPACING / this.state.camera.zoom);
		if (tail.length > 0) {
			gesture.stroke.points.push(...tail);
		}
		this.ctx.doc.pushUndoSnapshot();
		gesture.stroke.bounds = computeBounds(gesture.stroke.points, gesture.stroke.baseWidth);
		this.ctx.doc.addStroke(gesture.stroke);
		this.ctx.persistence.markStrokesDirty([gesture.stroke.id]);
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('strokes');
	}

	private updateHoverTargets(e: PointerEvent): void {
		const effectiveMode = this.state.effectiveMode;
		if (effectiveMode !== 'select' && effectiveMode !== 'link') {
			if (this.state.clearHoverTargets()) {
				this.ctx.viewport.scheduleRender();
			}
			return;
		}
		const { wx, wy } = this.getCanvasPoint(e);
		const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
		const imageHit =
			effectiveMode === 'select' && !captureHit
				? findImageAt(this.ctx.doc.images, wx, wy)
				: undefined;
		const linkHit =
			!captureHit && !imageHit
				? findLinkAt(this.ctx.doc.links, this.ctx.doc.captureById, this.state.camera, wx, wy)
				: undefined;
		if (
			this.state.setHoverTargets({
				captureId: captureHit ? captureHit.id : null,
				imageId: imageHit ? imageHit.id : null,
				linkId: linkHit ? linkHit.id : null
			})
		) {
			this.ctx.viewport.scheduleRender();
		}
	}

	private captureSelectionSnapshot(): SelectionSnapshot {
		return {
			selectedCaptureIds: [...this.state.selectedCaptureIds],
			selectedImageIds: [...this.state.selectedImageIds],
			selectedLinkId: this.state.selectedLinkId
		};
	}

	private createGroupDragState(
		groups: readonly CaptureGroup[],
		images: readonly CanvasImage[],
		startWorld: { x: number; y: number },
		priorSelection: SelectionSnapshot,
		toggleOnClick: { kind: 'capture' | 'image'; id: string } | null = null
	): GroupDragState {
		const seenCaptureIds: Record<string, true> = {};
		const movingGroups: CaptureGroup[] = [];
		for (const g of groups) {
			if (!seenCaptureIds[g.id]) {
				seenCaptureIds[g.id] = true;
				movingGroups.push(g);
			}
		}
		for (const g of this.ctx.doc.collectCapturesForImages(images)) {
			if (!seenCaptureIds[g.id]) {
				seenCaptureIds[g.id] = true;
				movingGroups.push(g);
			}
		}

		const imageItems = images.map((img) => ({
			id: img.id,
			image: img,
			origRect: { ...img.rect }
		}));
		const draggedImageIds = new Set(imageItems.map((item) => item.id));
		const origStrokes = this.ctx.doc.collectStrokesForGroups(movingGroups).map((s) => ({
			stroke: s,
			origPoints: s.points.map((p) => ({ ...p })),
			origBounds: { ...s.bounds }
		}));
		const draggedStrokeIds = new Set(origStrokes.map((item) => item.stroke.id));
		this.ctx.doc.freezeChains();
		return {
			startWorld,
			items: movingGroups.map((g) => ({ id: g.id, group: g, origRect: { ...g.rect } })),
			imageItems,
			draggedImageIds,
			origStrokes,
			draggedStrokeIds,
			offsetX: 0,
			offsetY: 0,
			toggleOnClick,
			priorSelection,
			undoTaken: false,
			moved: false
		};
	}

	private selectAndCreateGroupDrag(
		hit: { kind: 'capture' | 'image'; id: string },
		startWorld: { x: number; y: number },
		isMultiModifier: boolean
	): GroupDragState {
		const priorSelection = this.captureSelectionSnapshot();
		const runSync = this.ctx.flushSync ?? ((fn: () => void) => fn());
		let toggleOnClick: { kind: 'capture' | 'image'; id: string } | null = null;
		runSync(() => {
			const isSelected =
				hit.kind === 'capture'
					? this.state.selectedCaptureSet.has(hit.id)
					: this.state.selectedImageSet.has(hit.id);
			if (isMultiModifier) {
				if (isSelected) {
					toggleOnClick = hit;
					this.state.clearSelectedLink();
				} else if (hit.kind === 'capture') {
					this.state.addCaptureToSelection(hit.id);
				} else {
					this.state.addImageToSelection(hit.id);
				}
			} else if (!isSelected) {
				if (hit.kind === 'capture') {
					this.state.selectSingleCapture(hit.id);
				} else {
					this.state.selectSingleImage(hit.id);
				}
			} else {
				this.state.clearSelectedLink();
			}
		});
		const activeCaptureSet = new Set(this.state.selectedCaptureIds);
		const activeImageSet = new Set(this.state.selectedImageIds);
		const groupsToMove = this.ctx.doc.captureGroups.filter((g) => activeCaptureSet.has(g.id));
		const imagesToMove = this.ctx.doc.images.filter((img) => activeImageSet.has(img.id));
		return this.createGroupDragState(
			groupsToMove,
			imagesToMove,
			startWorld,
			priorSelection,
			toggleOnClick
		);
	}

	private applyGroupDrag(drag: GroupDragState, wx: number, wy: number): void {
		const dx = wx - drag.startWorld.x;
		const dy = wy - drag.startWorld.y;
		if (!drag.moved && Math.hypot(dx, dy) > 2 / this.state.camera.zoom) {
			drag.moved = true;
		}
		if (!drag.moved) return;
		if (
			!drag.undoTaken &&
			(drag.origStrokes.length > 0 || drag.imageItems.length > 0 || drag.items.length > 0)
		) {
			this.ctx.doc.pushUndoSnapshot();
			drag.undoTaken = true;
		}
		for (const item of drag.items) {
			item.group.rect = {
				x: item.origRect.x + dx,
				y: item.origRect.y + dy,
				width: item.origRect.width,
				height: item.origRect.height
			};
		}
		if (drag.origStrokes.length > 0 || drag.imageItems.length > 0) {
			drag.offsetX = dx;
			drag.offsetY = dy;
		}
		this.ctx.viewport.scheduleRender();
	}

	private updateGroupDrag(gesture: GroupDragGesture, e: PointerEvent): void {
		const { wx, wy } = this.getCanvasPoint(e);
		this.applyGroupDrag(gesture.drag, wx, wy);
	}

	private finishGroupDragState(drag: GroupDragState): void {
		this.ctx.doc.unfreezeChains();
		if (!drag.moved && drag.toggleOnClick) {
			const { kind, id: removeId } = drag.toggleOnClick;
			if (kind === 'capture') {
				this.state.removeCaptureFromSelection(removeId);
			} else {
				this.state.removeImageFromSelection(removeId);
			}
			this.ctx.viewport.scheduleRender();
		} else if (drag.moved) {
			if (drag.origStrokes.length > 0 && (drag.offsetX !== 0 || drag.offsetY !== 0)) {
				const dx = drag.offsetX;
				const dy = drag.offsetY;
				const replacements: Record<string, Stroke | undefined> = {};
				for (const item of drag.origStrokes) {
					replacements[item.stroke.id] = {
						...item.stroke,
						points: item.origPoints.map((p) => ({
							x: p.x + dx,
							y: p.y + dy,
							pressure: p.pressure
						})),
						bounds: {
							x: item.origBounds.x + dx,
							y: item.origBounds.y + dy,
							width: item.origBounds.width,
							height: item.origBounds.height
						}
					};
				}
				this.ctx.doc.replaceStrokesById(replacements);
			}
			if (drag.imageItems.length > 0 && (drag.offsetX !== 0 || drag.offsetY !== 0)) {
				const dx = drag.offsetX;
				const dy = drag.offsetY;
				for (const item of drag.imageItems) {
					item.image.rect = {
						x: item.origRect.x + dx,
						y: item.origRect.y + dy,
						width: item.origRect.width,
						height: item.origRect.height
					};
				}
				this.ctx.doc.bumpBaseSceneVersion();
			}
			const dirty: StorageSlice[] = [];
			if (drag.items.length > 0) dirty.push('captures');
			if (drag.imageItems.length > 0) {
				this.ctx.persistence.markImagesDirty(drag.imageItems.map((item) => item.image.id));
				dirty.push('images');
			}
			if (drag.origStrokes.length > 0) {
				this.ctx.persistence.markStrokesDirty(drag.origStrokes.map((item) => item.stroke.id));
				dirty.push('strokes');
			}
			if (dirty.length > 0) this.ctx.persistence.schedulePersist(...dirty);
			this.ctx.viewport.scheduleRender();
		}
	}

	private cancelGroupDragState(drag: GroupDragState): void {
		for (const item of drag.items) {
			item.group.rect = { ...item.origRect };
		}
		drag.offsetX = 0;
		drag.offsetY = 0;
		if (drag.undoTaken) {
			this.ctx.doc.popUndoSnapshot();
		}
		this.state.setSelection(drag.priorSelection);
		this.ctx.doc.unfreezeChains();
		this.ctx.viewport.scheduleRender();
	}

	private beginLinkDrag(
		fromId: string,
		world: { x: number; y: number },
		pointerId: number,
		captureTarget: Element | null,
		source: GestureSource,
		startScreen: { x: number; y: number } | null
	): void {
		this.beginGesture({
			kind: 'link-drag',
			pointerId,
			captureTarget,
			source,
			startScreen,
			drag: {
				fromId,
				currentWorld: world,
				targetId: null,
				invalidTargetId: null
			}
		});
		this.state.clearSelectedLink();
		this.ctx.viewport.scheduleRender();
	}

	private updateLinkDrag(gesture: LinkDragGesture, e: PointerEvent): void {
		if (
			gesture.source === 'handle' &&
			gesture.startScreen &&
			Math.hypot(e.clientX - gesture.startScreen.x, e.clientY - gesture.startScreen.y) >
				MIN_LINK_DRAG_SCREEN_DISTANCE
		) {
			this.lastLinkDragMoved = true;
		}
		const { wx, wy } = this.getCanvasPoint(e);
		const drag = gesture.drag;
		drag.currentWorld = { x: wx, y: wy };
		const hit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
		if (hit && hit.id !== drag.fromId) {
			if (this.ctx.doc.canCreateLink(drag.fromId, hit.id)) {
				drag.targetId = hit.id;
				drag.invalidTargetId = null;
			} else {
				drag.targetId = null;
				drag.invalidTargetId = hit.id;
			}
		} else {
			drag.targetId = null;
			drag.invalidTargetId = null;
		}
		this.ctx.viewport.scheduleRender();
	}

	startHandleLinkDrag = (e: PointerEvent, group: CaptureGroup): void => {
		if (e.button !== 0 || !this.ctx.viewport.hasCanvas() || this.activeGesture.kind !== 'idle') {
			return;
		}
		e.stopPropagation();
		this.lastLinkDragMoved = false;
		this.ctx.viewport.refreshCanvasRect();
		const { wx, wy } = this.getCanvasPoint(e);
		this.beginLinkDrag(
			group.id,
			{ x: wx, y: wy },
			e.pointerId,
			getElementCaptureTarget(e.currentTarget),
			'handle',
			{ x: e.clientX, y: e.clientY }
		);
	};

	moveHandleLinkDrag = (e: PointerEvent): void => {
		if (
			this.activeGesture.kind !== 'link-drag' ||
			this.activeGesture.source !== 'handle' ||
			this.activeGesture.pointerId !== e.pointerId ||
			!this.ctx.viewport.hasCanvas()
		) {
			return;
		}
		this.updateLinkDrag(this.activeGesture, e);
	};

	finishHandleLinkDrag = (e: PointerEvent): void => {
		if (
			this.activeGesture.kind !== 'link-drag' ||
			this.activeGesture.source !== 'handle' ||
			this.activeGesture.pointerId !== e.pointerId
		) {
			return;
		}
		this.finishPointer(e);
	};

	startHandleDrag = (e: PointerEvent, group: CaptureGroup): void => {
		if (e.button !== 0 || this.activeGesture.kind !== 'idle') {
			return;
		}
		e.stopPropagation();
		const priorSelection = this.captureSelectionSnapshot();
		if (!this.state.selectedCaptureSet.has(group.id)) {
			this.state.selectSingleCapture(group.id);
		}
		this.lastHandleDragMoved = false;
		this.ctx.viewport.refreshCanvasRect();
		const { wx, wy } = this.getCanvasPoint(e);
		const groupsToMove = this.ctx.doc.captureGroups.filter((g) =>
			this.state.selectedCaptureSet.has(g.id)
		);
		const imagesToMove = this.ctx.doc.images.filter((img) =>
			this.state.selectedImageSet.has(img.id)
		);
		this.beginGesture({
			kind: 'group-drag',
			pointerId: e.pointerId,
			captureTarget: getElementCaptureTarget(e.currentTarget),
			source: 'handle',
			drag: this.createGroupDragState(groupsToMove, imagesToMove, { x: wx, y: wy }, priorSelection)
		});
		this.ctx.viewport.scheduleRender();
	};

	startImageHandleDrag = (e: PointerEvent, image: CanvasImage): void => {
		if (e.button !== 0 || this.activeGesture.kind !== 'idle') {
			return;
		}
		e.stopPropagation();
		const priorSelection = this.captureSelectionSnapshot();
		if (!this.state.selectedImageSet.has(image.id)) {
			this.state.selectSingleImage(image.id);
		}
		this.lastHandleDragMoved = false;
		this.ctx.viewport.refreshCanvasRect();
		const { wx, wy } = this.getCanvasPoint(e);
		const groupsToMove = this.ctx.doc.captureGroups.filter((g) =>
			this.state.selectedCaptureSet.has(g.id)
		);
		const imagesToMove = this.ctx.doc.images.filter((img) =>
			this.state.selectedImageSet.has(img.id)
		);
		this.beginGesture({
			kind: 'group-drag',
			pointerId: e.pointerId,
			captureTarget: getElementCaptureTarget(e.currentTarget),
			source: 'handle',
			drag: this.createGroupDragState(groupsToMove, imagesToMove, { x: wx, y: wy }, priorSelection)
		});
		this.ctx.viewport.scheduleRender();
	};

	moveHandleDrag = (e: PointerEvent): void => {
		if (
			this.activeGesture.kind !== 'group-drag' ||
			this.activeGesture.source !== 'handle' ||
			this.activeGesture.pointerId !== e.pointerId
		) {
			return;
		}
		this.updateGroupDrag(this.activeGesture, e);
	};

	finishHandleDrag = (e: PointerEvent): void => {
		if (
			this.activeGesture.kind !== 'group-drag' ||
			this.activeGesture.source !== 'handle' ||
			this.activeGesture.pointerId !== e.pointerId
		) {
			return;
		}
		this.finishPointer(e);
	};

	handleCanvasDblClick = (e: MouseEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;
		const effectiveMode = this.state.effectiveMode;
		if (effectiveMode !== 'select' && effectiveMode !== 'capture' && !e.ctrlKey && !e.metaKey) {
			return;
		}
		const { wx, wy } = this.getCanvasPoint(e);
		const hit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
		if (hit) {
			this.ctx.toggleCapturePopover(hit.id);
		}
	};

	handlePopoverDblClick = (e: MouseEvent, group: CaptureGroup): void => {
		if (this.state.zoomedCaptureId === group.id) return;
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
		if (!this.ctx.viewport.hasCanvas() || this.activeGesture.kind !== 'idle') return;

		const shouldPan = e.button === 1 || this.state.spacePressed;
		if (!shouldPan && e.button !== 0) return;

		this.ctx.viewport.refreshCanvasRect();
		const { sx, sy, wx, wy } = this.getCanvasPoint(e);

		if (shouldPan) {
			this.beginGesture({
				kind: 'pan',
				pointerId: e.pointerId,
				captureTarget: this.ctx.viewport.canvas,
				lastScreen: { x: sx, y: sy }
			});
			this.state.setPanning(true);
			return;
		}

		const linkingFromId = this.state.linkingFromCaptureId;
		if (linkingFromId) {
			const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
			const targetCaptureId =
				captureHit && this.ctx.doc.canCreateLink(linkingFromId, captureHit.id)
					? captureHit.id
					: null;
			this.beginGesture({
				kind: 'link-picker-press',
				pointerId: e.pointerId,
				captureTarget: this.ctx.viewport.canvas,
				fromId: linkingFromId,
				targetCaptureId,
				startScreen: { x: sx, y: sy }
			});
			return;
		}

		const mode = this.state.mode;

		if (mode === 'select' || e.ctrlKey || e.metaKey) {
			const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
			const imageHit = captureHit ? undefined : findImageAt(this.ctx.doc.images, wx, wy);
			const isMultiModifier = e.ctrlKey || e.metaKey || e.shiftKey;
			const hit = captureHit
				? { kind: 'capture' as const, id: captureHit.id }
				: imageHit
					? { kind: 'image' as const, id: imageHit.id }
					: null;
			if (hit) {
				this.beginGesture({
					kind: 'group-drag',
					pointerId: e.pointerId,
					captureTarget: this.ctx.viewport.canvas,
					source: 'canvas',
					drag: this.selectAndCreateGroupDrag(hit, { x: wx, y: wy }, isMultiModifier)
				});
				this.ctx.viewport.scheduleRender();
			} else {
				const linkHit = findLinkAt(
					this.ctx.doc.links,
					this.ctx.doc.captureById,
					this.state.camera,
					wx,
					wy
				);
				if (linkHit) {
					this.beginGesture({
						kind: 'selection-press',
						pointerId: e.pointerId,
						captureTarget: this.ctx.viewport.canvas,
						target: { kind: 'link', id: linkHit.id },
						startScreen: { x: sx, y: sy }
					});
				} else if (!isMultiModifier) {
					this.beginGesture({
						kind: 'selection-press',
						pointerId: e.pointerId,
						captureTarget: this.ctx.viewport.canvas,
						target: { kind: 'clear' },
						startScreen: { x: sx, y: sy }
					});
				}
			}
		} else if (mode === 'link') {
			const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
			if (captureHit) {
				this.beginLinkDrag(
					captureHit.id,
					{ x: wx, y: wy },
					e.pointerId,
					this.ctx.viewport.canvas,
					'canvas',
					null
				);
			} else {
				const linkHit = findLinkAt(
					this.ctx.doc.links,
					this.ctx.doc.captureById,
					this.state.camera,
					wx,
					wy
				);
				this.beginGesture({
					kind: 'selection-press',
					pointerId: e.pointerId,
					captureTarget: this.ctx.viewport.canvas,
					target: linkHit ? { kind: 'link', id: linkHit.id } : { kind: 'clear' },
					startScreen: { x: sx, y: sy }
				});
			}
		} else if (mode === 'write') {
			const pt: Point = { x: wx, y: wy, pressure: getPressure(e) };
			const smoother = new StrokeSmoother();
			const initialPoints = smoother.start(pt, e.timeStamp);
			const penWidth = this.state.penWidth;
			this.beginGesture({
				kind: 'draw',
				pointerId: e.pointerId,
				captureTarget: this.ctx.viewport.canvas,
				smoother,
				stroke: {
					id: crypto.randomUUID(),
					points: initialPoints,
					bounds: computeBounds(initialPoints, penWidth),
					color: STROKE_COLOR,
					baseWidth: penWidth
				}
			});
			this.ctx.viewport.scheduleRender();
		} else if (mode === 'erase') {
			const gesture: EraseGesture = {
				kind: 'erase',
				pointerId: e.pointerId,
				captureTarget: this.ctx.viewport.canvas,
				snapshotTaken: false
			};
			this.beginGesture(gesture);
			this.eraseAt(gesture, wx, wy);
		} else {
			this.state.setDraftCaptureRect(null);
			this.beginGesture({
				kind: 'marquee',
				pointerId: e.pointerId,
				captureTarget: this.ctx.viewport.canvas,
				start: { x: wx, y: wy },
				rect: { x: wx, y: wy, width: 0, height: 0 }
			});
			this.ctx.viewport.scheduleRender();
		}
	};

	handlePointerMove = (e: PointerEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;

		if (this.activeGesture.kind === 'idle') {
			this.updateHoverTargets(e);
			return;
		}

		if (this.activeGesture.pointerId !== e.pointerId) return;

		switch (this.activeGesture.kind) {
			case 'link-drag':
				this.updateLinkDrag(this.activeGesture, e);
				return;
			case 'group-drag':
				this.updateGroupDrag(this.activeGesture, e);
				return;
			case 'pan': {
				const { sx, sy } = this.getCanvasPoint(e);
				const dx = sx - this.activeGesture.lastScreen.x;
				const dy = sy - this.activeGesture.lastScreen.y;
				const camera = this.state.camera;
				this.state.setCamera({
					...camera,
					x: camera.x - dx / camera.zoom,
					y: camera.y - dy / camera.zoom
				});
				this.activeGesture.lastScreen = { x: sx, y: sy };
				this.ctx.viewport.scheduleRender();
				return;
			}
			case 'draw': {
				const { wx, wy } = this.getCanvasPoint(e);
				const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
				const samples = coalesced.length > 0 ? coalesced : [e];
				const minSpacing = MIN_STROKE_SCREEN_SPACING / this.state.camera.zoom;
				let added = false;

				for (const sample of samples) {
					const pos = sample === e ? { wx, wy } : this.getCanvasPoint(sample);
					const modeled = this.activeGesture.smoother.update(
						{ x: pos.wx, y: pos.wy, pressure: getPressure(sample) },
						sample.timeStamp,
						minSpacing
					);
					if (modeled.length > 0) {
						this.activeGesture.stroke.points.push(...modeled);
						added = true;
					}
				}

				if (added) {
					this.ctx.viewport.scheduleRender();
				}
				return;
			}
			case 'erase': {
				const { wx, wy } = this.getCanvasPoint(e);
				this.eraseAt(this.activeGesture, wx, wy);
				return;
			}
			case 'marquee': {
				const { wx, wy } = this.getCanvasPoint(e);
				this.activeGesture.rect = normalizeRect(
					this.activeGesture.start.x,
					this.activeGesture.start.y,
					wx,
					wy
				);
				this.ctx.viewport.scheduleRender();
				return;
			}
			case 'link-picker-press':
			case 'selection-press':
				return;
		}
	};

	finishPointer = (e: PointerEvent): void => {
		if (this.activeGesture.kind === 'idle' || this.activeGesture.pointerId !== e.pointerId) {
			return;
		}
		const isPendingDiscretePress =
			this.activeGesture.kind === 'link-picker-press' ||
			this.activeGesture.kind === 'selection-press';
		if (e.type === 'pointercancel' || (isPendingDiscretePress && e.type === 'lostpointercapture')) {
			this.cancelActiveGesture();
			return;
		}

		const gesture = this.releaseActiveGesture();
		switch (gesture.kind) {
			case 'idle':
				return;
			case 'link-picker-press': {
				if (this.state.linkingFromCaptureId !== gesture.fromId) {
					return;
				}
				const { sx, sy, wx, wy } = this.getCanvasPoint(e);
				const releaseHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
				if (gesture.targetCaptureId !== null) {
					if (
						releaseHit &&
						releaseHit.id === gesture.targetCaptureId &&
						this.ctx.doc.canCreateLink(gesture.fromId, releaseHit.id)
					) {
						this.ctx.completeLinkSelection(releaseHit.id);
					}
				} else {
					const movedDistance = Math.hypot(sx - gesture.startScreen.x, sy - gesture.startScreen.y);
					const hitEligibleCapture =
						releaseHit !== undefined && this.ctx.doc.canCreateLink(gesture.fromId, releaseHit.id);
					if (movedDistance <= CLICK_MOVE_THRESHOLD_PX && !hitEligibleCapture) {
						this.ctx.cancelLinkPicker();
					}
				}
				return;
			}
			case 'selection-press': {
				const { sx, sy, wx, wy } = this.getCanvasPoint(e);
				if (gesture.target.kind === 'link') {
					const releaseLink = findLinkAt(
						this.ctx.doc.links,
						this.ctx.doc.captureById,
						this.state.camera,
						wx,
						wy
					);
					if (releaseLink && releaseLink.id === gesture.target.id) {
						this.state.selectLink(releaseLink.id);
						this.ctx.viewport.scheduleRender();
					}
				} else {
					const movedDistance = Math.hypot(sx - gesture.startScreen.x, sy - gesture.startScreen.y);
					if (movedDistance <= CLICK_MOVE_THRESHOLD_PX) {
						this.state.clearSelection();
						this.ctx.viewport.scheduleRender();
					}
				}
				return;
			}
			case 'link-drag':
				if (gesture.drag.targetId) {
					if (gesture.source === 'handle') {
						this.lastLinkDragMoved = true;
					}
					if (this.ctx.createLink(gesture.drag.fromId, gesture.drag.targetId)) {
						this.ctx.announce('Linked captures into a derivation chain.');
					}
				} else {
					this.ctx.viewport.scheduleRender();
				}
				return;
			case 'group-drag':
				if (gesture.source === 'handle') {
					this.lastHandleDragMoved = gesture.drag.moved;
				}
				this.finishGroupDragState(gesture.drag);
				return;
			case 'pan':
				this.state.setPanning(false);
				this.ctx.persistence.schedulePersist('camera');
				return;
			case 'erase':
				return;
			case 'draw':
				this.commitActiveStroke(gesture);
				return;
			case 'marquee': {
				const finalRect = gesture.rect;
				this.ctx.viewport.scheduleRender();

				if (finalRect.width >= MIN_CAPTURE_SIZE && finalRect.height >= MIN_CAPTURE_SIZE) {
					this.ctx.createCaptureFromRect(finalRect, { animateFrom: finalRect });
				} else {
					const captureHit = findCaptureGroupAt(
						this.ctx.doc.captureGroups,
						finalRect.x,
						finalRect.y
					);
					if (captureHit) {
						this.state.selectSingleCapture(captureHit.id);
					} else {
						const imageHit = findImageAt(this.ctx.doc.images, finalRect.x, finalRect.y);
						if (imageHit) {
							this.state.selectSingleImage(imageHit.id);
						} else {
							this.state.clearSelection();
						}
					}
					this.ctx.viewport.scheduleRender();
				}
				return;
			}
		}
	};
}
