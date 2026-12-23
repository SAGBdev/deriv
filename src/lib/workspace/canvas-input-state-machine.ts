import {
	computeBounds,
	normalizeRect,
	pointNearStroke,
	screenToWorld
} from '#lib/canvas/camera.ts';
import { StrokeSmoother } from '#lib/canvas/smoother.ts';
import type { Camera, Point, Rect, Stroke } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { findCaptureGroupAt, findImageAt, findLinkAt } from './canvas-hit-testing.ts';
import type { ViewportRect } from './canvas-viewport-adapter.ts';
import type { StorageSlice } from './storage.ts';
import {
	MIN_CAPTURE_SIZE,
	type CanvasImage,
	type CaptureGroup,
	type GroupDragState,
	type LinkDragState,
	type WorkspaceMode
} from './types.ts';

const STROKE_COLOR = '#171614';
const ERASER_SCREEN_RADIUS = 12;
const MIN_STROKE_SCREEN_SPACING = 1.5;

export interface PointerRenderOverlayState {
	activeStroke: Stroke | null;
	linkDrag: LinkDragState | null;
	selectionRect: Rect | null;
	draggedStrokeOffset: { strokeIds: ReadonlySet<string>; dx: number; dy: number } | null;
	draggedImageOffset: { imageIds: ReadonlySet<string>; dx: number; dy: number } | null;
}

export interface CanvasPointerStatePort {
	readonly mode: WorkspaceMode;
	readonly effectiveMode: WorkspaceMode;
	readonly penWidth: number;
	camera: Camera;
	readonly spacePressed: boolean;
	isPanning: boolean;
	selectedCaptureIds: string[];
	readonly selectedCaptureSet: ReadonlySet<string>;
	selectedImageIds: string[];
	readonly selectedImageSet: ReadonlySet<string>;
	selectedLinkId: string | null;
	hoveredCaptureId: string | null;
	hoveredImageId: string | null;
	hoveredLinkId: string | null;
	readonly linkingFromCaptureId: string | null;
	draftCaptureRect: Rect | null;
}

export type CanvasPointerDocPort = Pick<
	CanvasDocumentState,
	| 'strokes'
	| 'images'
	| 'captureGroups'
	| 'captureById'
	| 'links'
	| 'canCreateLink'
	| 'addStroke'
	| 'setStrokes'
	| 'replaceStrokesById'
	| 'pushUndoSnapshot'
	| 'popUndoSnapshot'
	| 'collectCapturesForImages'
	| 'collectStrokesForGroups'
	| 'freezeChains'
	| 'unfreezeChains'
	| 'bumpBaseSceneVersion'
>;

export interface CanvasPointerViewportPort {
	readonly canvas: Element | null;
	hasCanvas: () => boolean;
	refreshCanvasRect: () => void;
	getCanvasRect: () => ViewportRect;
	scheduleRender: () => void;
}

export interface CanvasPointerPersistencePort {
	schedulePersist: (...slices: StorageSlice[]) => void;
	markStrokesDirty: (ids: Iterable<string>) => void;
	markStrokesDeleted: (ids: Iterable<string>) => void;
	markImagesDirty: (ids: Iterable<string>) => void;
}

export interface CanvasPointerGestureContext {
	doc: CanvasPointerDocPort;
	state: CanvasPointerStatePort;
	viewport: CanvasPointerViewportPort;
	persistence: CanvasPointerPersistencePort;
	createCaptureFromRect: (
		rect: Rect,
		options?: { animateFrom?: Rect | null; announceMessage?: string }
	) => CaptureGroup | null;
	createLink: (fromId: string, toId: string, label?: string) => boolean;
	completeLinkSelection: (toId: string) => boolean;
	cancelLinkPicker: (announceCancel?: boolean) => void;
	toggleCapturePopover: (id: string) => void;
	announce: (message: string) => void;
	flushSync?: (fn: () => void) => void;
}

export class CanvasInputStateMachine {
	private activeStroke: Stroke | null = null;
	private strokeSmoother: StrokeSmoother | null = null;
	private isErasing = false;
	private eraseSnapshotTaken = false;
	private selectionStart: { x: number; y: number } | null = null;
	private selectionRect: Rect | null = null;
	private activePointerId: number | null = null;
	private panLastScreen: { x: number; y: number } | null = null;
	private draggingGroup: GroupDragState | null = null;
	private linkDrag: LinkDragState | null = null;
	private lastHandleDragMoved = false;
	private lastLinkDragStart: { x: number; y: number } | null = null;
	private lastLinkDragMoved = false;

	private readonly ctx: CanvasPointerGestureContext;

	constructor(ctx: CanvasPointerGestureContext) {
		this.ctx = ctx;
	}

	private get state(): CanvasPointerStatePort {
		return this.ctx.state;
	}

	getRenderOverlayState(): PointerRenderOverlayState {
		const drag = this.draggingGroup;
		const hasOffset = drag !== null && drag.moved && (drag.offsetX !== 0 || drag.offsetY !== 0);
		return {
			activeStroke: this.activeStroke,
			linkDrag: this.linkDrag,
			selectionRect: this.selectionRect,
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

	resetTransientState(): void {
		this.activeStroke = null;
		this.strokeSmoother = null;
		this.isErasing = false;
		this.eraseSnapshotTaken = false;
		this.selectionStart = null;
		this.selectionRect = null;
		this.activePointerId = null;
		this.panLastScreen = null;
		this.draggingGroup = null;
		this.linkDrag = null;
	}

	cancelActiveGesture(): boolean {
		if (this.draggingGroup) {
			this.cancelGroupDragState(this.draggingGroup);
			return true;
		}
		if (this.linkDrag) {
			this.linkDrag = null;
			this.ctx.viewport.scheduleRender();
			return true;
		}
		if (this.selectionStart || this.selectionRect) {
			this.selectionStart = null;
			this.selectionRect = null;
			this.ctx.viewport.scheduleRender();
			return true;
		}
		return false;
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

	private getPressure(e: { pointerType?: string; pressure?: number }): number {
		if (e.pointerType === 'pen' && (e.pressure ?? 0) > 0) {
			return e.pressure!;
		}
		return 0.5;
	}

	private eraseAt(wx: number, wy: number): void {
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

		if (!this.eraseSnapshotTaken) {
			this.ctx.doc.pushUndoSnapshot();
			this.eraseSnapshotTaken = true;
		}
		this.ctx.doc.setStrokes(remaining, true);
		this.ctx.persistence.markStrokesDeleted(erasedIds);
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('strokes');
	}

	private createGroupDragState(
		groups: readonly CaptureGroup[],
		images: readonly CanvasImage[],
		startWorld: { x: number; y: number },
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
			undoTaken: false,
			moved: false
		};
	}

	private selectAndStartGroupDrag(
		hit: { kind: 'capture' | 'image'; id: string },
		startWorld: { x: number; y: number },
		isMultiModifier: boolean
	): void {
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
				} else if (hit.kind === 'capture') {
					this.state.selectedCaptureIds = [...this.state.selectedCaptureIds, hit.id];
				} else {
					this.state.selectedImageIds = [...this.state.selectedImageIds, hit.id];
				}
			} else if (!isSelected) {
				this.state.selectedCaptureIds = hit.kind === 'capture' ? [hit.id] : [];
				this.state.selectedImageIds = hit.kind === 'image' ? [hit.id] : [];
			}
			this.state.selectedLinkId = null;
		});
		const activeCaptureSet = new Set(this.state.selectedCaptureIds);
		const activeImageSet = new Set(this.state.selectedImageIds);
		const groupsToMove = this.ctx.doc.captureGroups.filter((g) => activeCaptureSet.has(g.id));
		const imagesToMove = this.ctx.doc.images.filter((img) => activeImageSet.has(img.id));
		this.draggingGroup = this.createGroupDragState(
			groupsToMove,
			imagesToMove,
			startWorld,
			toggleOnClick
		);
	}

	private applyGroupDrag(state: GroupDragState, wx: number, wy: number): void {
		const dx = wx - state.startWorld.x;
		const dy = wy - state.startWorld.y;
		if (!state.moved && Math.hypot(dx, dy) > 2 / this.state.camera.zoom) {
			state.moved = true;
		}
		if (
			state.moved &&
			!state.undoTaken &&
			(state.origStrokes.length > 0 || state.imageItems.length > 0)
		) {
			this.ctx.doc.pushUndoSnapshot();
			state.undoTaken = true;
		}
		for (const item of state.items) {
			item.group.rect = {
				x: item.origRect.x + dx,
				y: item.origRect.y + dy,
				width: item.origRect.width,
				height: item.origRect.height
			};
		}
		if (state.moved && (state.origStrokes.length > 0 || state.imageItems.length > 0)) {
			state.offsetX = dx;
			state.offsetY = dy;
		}
		this.ctx.viewport.scheduleRender();
	}

	private finishGroupDragState(state: GroupDragState): void {
		this.ctx.doc.unfreezeChains();
		this.draggingGroup = null;
		if (!state.moved && state.toggleOnClick) {
			const { kind, id: removeId } = state.toggleOnClick;
			if (kind === 'capture') {
				this.state.selectedCaptureIds = this.state.selectedCaptureIds.filter(
					(id) => id !== removeId
				);
			} else {
				this.state.selectedImageIds = this.state.selectedImageIds.filter((id) => id !== removeId);
			}
			this.ctx.viewport.scheduleRender();
		} else if (state.moved) {
			if (state.origStrokes.length > 0 && (state.offsetX !== 0 || state.offsetY !== 0)) {
				const dx = state.offsetX;
				const dy = state.offsetY;
				const replacements: Record<string, Stroke | undefined> = {};
				for (const item of state.origStrokes) {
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
			if (state.imageItems.length > 0 && (state.offsetX !== 0 || state.offsetY !== 0)) {
				const dx = state.offsetX;
				const dy = state.offsetY;
				for (const item of state.imageItems) {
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
			if (state.items.length > 0) dirty.push('captures');
			if (state.imageItems.length > 0) {
				this.ctx.persistence.markImagesDirty(state.imageItems.map((item) => item.image.id));
				dirty.push('images');
			}
			if (state.origStrokes.length > 0) {
				this.ctx.persistence.markStrokesDirty(state.origStrokes.map((item) => item.stroke.id));
				dirty.push('strokes');
			}
			if (dirty.length > 0) this.ctx.persistence.schedulePersist(...dirty);
			this.ctx.viewport.scheduleRender();
		}
	}

	private cancelGroupDragState(state: GroupDragState): void {
		for (const item of state.items) {
			item.group.rect = { ...item.origRect };
		}
		state.offsetX = 0;
		state.offsetY = 0;
		if (state.undoTaken) {
			this.ctx.doc.popUndoSnapshot();
		}
		this.ctx.doc.unfreezeChains();
		this.draggingGroup = null;
		this.activePointerId = null;
		this.ctx.viewport.scheduleRender();
	}

	private trySetPointerCapture(target: Element | null, pointerId: number): void {
		try {
			if (target && typeof target.setPointerCapture === 'function') {
				target.setPointerCapture(pointerId);
			}
		} catch {
			// Ignore synthetic PointerEvents without an active pointer
		}
	}

	private tryReleasePointerCapture(target: Element | null, pointerId: number): void {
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

	private updateLinkDragTarget(wx: number, wy: number): void {
		if (!this.linkDrag) return;
		this.linkDrag.currentWorld = { x: wx, y: wy };
		const hit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
		if (hit && hit.id !== this.linkDrag.fromId) {
			if (this.ctx.doc.canCreateLink(this.linkDrag.fromId, hit.id)) {
				this.linkDrag.targetId = hit.id;
				this.linkDrag.invalidTargetId = null;
			} else {
				this.linkDrag.targetId = null;
				this.linkDrag.invalidTargetId = hit.id;
			}
		} else {
			this.linkDrag.targetId = null;
			this.linkDrag.invalidTargetId = null;
		}
	}

	startHandleLinkDrag = (e: PointerEvent, group: CaptureGroup): void => {
		if (e.button !== 0 || !this.ctx.viewport.hasCanvas()) return;
		e.stopPropagation();
		if (typeof HTMLElement !== 'undefined' && e.currentTarget instanceof HTMLElement) {
			this.trySetPointerCapture(e.currentTarget, e.pointerId);
		}
		this.activePointerId = e.pointerId;
		this.lastLinkDragStart = { x: e.clientX, y: e.clientY };
		this.lastLinkDragMoved = false;
		this.ctx.viewport.refreshCanvasRect();
		const { wx, wy } = this.getCanvasPoint(e);
		this.linkDrag = {
			fromId: group.id,
			currentWorld: { x: wx, y: wy },
			targetId: null,
			invalidTargetId: null
		};
		this.state.selectedLinkId = null;
		this.ctx.viewport.scheduleRender();
	};

	moveHandleLinkDrag = (e: PointerEvent): void => {
		if (!this.linkDrag || this.activePointerId !== e.pointerId || !this.ctx.viewport.hasCanvas())
			return;
		if (
			this.lastLinkDragStart &&
			Math.hypot(e.clientX - this.lastLinkDragStart.x, e.clientY - this.lastLinkDragStart.y) > 4
		) {
			this.lastLinkDragMoved = true;
		}
		const { wx, wy } = this.getCanvasPoint(e);
		this.updateLinkDragTarget(wx, wy);
		this.ctx.viewport.scheduleRender();
	};

	finishHandleLinkDrag = (e: PointerEvent): void => {
		if (!this.linkDrag || this.activePointerId !== e.pointerId) return;
		this.activePointerId = null;
		this.lastLinkDragStart = null;
		const drag = this.linkDrag;
		this.linkDrag = null;
		if (drag.targetId) {
			this.lastLinkDragMoved = true;
			if (this.ctx.createLink(drag.fromId, drag.targetId)) {
				this.ctx.announce('Linked captures into a derivation chain.');
			}
		} else {
			this.ctx.viewport.scheduleRender();
		}
	};

	startHandleDrag = (e: PointerEvent, group: CaptureGroup): void => {
		if (e.button !== 0) return;
		e.stopPropagation();
		if (!this.state.selectedCaptureSet.has(group.id)) {
			this.state.selectedCaptureIds = [group.id];
			this.state.selectedImageIds = [];
		}
		if (typeof HTMLElement !== 'undefined' && e.currentTarget instanceof HTMLElement) {
			this.trySetPointerCapture(e.currentTarget, e.pointerId);
		}
		this.activePointerId = e.pointerId;
		this.lastHandleDragMoved = false;
		const groupsToMove = this.ctx.doc.captureGroups.filter((g) =>
			this.state.selectedCaptureSet.has(g.id)
		);
		const imagesToMove = this.ctx.doc.images.filter((img) =>
			this.state.selectedImageSet.has(img.id)
		);
		const zoom = this.state.camera.zoom;
		this.draggingGroup = this.createGroupDragState(groupsToMove, imagesToMove, {
			x: e.clientX / zoom,
			y: e.clientY / zoom
		});
		this.ctx.viewport.scheduleRender();
	};

	moveHandleDrag = (e: PointerEvent): void => {
		if (!this.draggingGroup || this.activePointerId !== e.pointerId) return;
		const zoom = this.state.camera.zoom;
		this.applyGroupDrag(this.draggingGroup, e.clientX / zoom, e.clientY / zoom);
	};

	finishHandleDrag = (e: PointerEvent): void => {
		if (!this.draggingGroup || this.activePointerId !== e.pointerId) return;
		this.activePointerId = null;
		if (e.type === 'pointercancel') {
			this.lastHandleDragMoved = false;
			this.cancelGroupDragState(this.draggingGroup);
			return;
		}
		this.lastHandleDragMoved = this.draggingGroup.moved;
		this.finishGroupDragState(this.draggingGroup);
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
		if (group.zoomed) return;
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
		if (!this.ctx.viewport.hasCanvas()) return;
		if (this.activePointerId !== null) return;

		const shouldPan = e.button === 1 || this.state.spacePressed;
		if (!shouldPan && e.button !== 0) return;

		this.activePointerId = e.pointerId;
		this.trySetPointerCapture(this.ctx.viewport.canvas, e.pointerId);
		this.ctx.viewport.refreshCanvasRect();

		const { sx, sy, wx, wy } = this.getCanvasPoint(e);

		if (shouldPan) {
			this.state.isPanning = true;
			this.panLastScreen = { x: sx, y: sy };
			return;
		}

		const linkingFromId = this.state.linkingFromCaptureId;
		if (linkingFromId) {
			const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
			this.tryReleasePointerCapture(this.ctx.viewport.canvas, e.pointerId);
			this.activePointerId = null;
			if (captureHit && this.ctx.doc.canCreateLink(linkingFromId, captureHit.id)) {
				this.ctx.completeLinkSelection(captureHit.id);
			} else {
				this.ctx.cancelLinkPicker();
			}
			return;
		}

		const mode = this.state.mode;

		if (mode === 'select' || e.ctrlKey || e.metaKey) {
			const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
			const imageHit = captureHit ? undefined : findImageAt(this.ctx.doc.images, wx, wy);
			const isMultiModifier = e.ctrlKey || e.metaKey || e.shiftKey;
			if (captureHit || imageHit) {
				this.selectAndStartGroupDrag(
					captureHit ? { kind: 'capture', id: captureHit.id } : { kind: 'image', id: imageHit!.id },
					{ x: wx, y: wy },
					isMultiModifier
				);
			} else {
				const linkHit = findLinkAt(
					this.ctx.doc.links,
					this.ctx.doc.captureById,
					this.state.camera,
					wx,
					wy
				);
				if (linkHit) {
					this.state.selectedLinkId = linkHit.id;
					this.state.selectedCaptureIds = [];
					this.state.selectedImageIds = [];
				} else if (!isMultiModifier) {
					this.state.selectedCaptureIds = [];
					this.state.selectedImageIds = [];
					this.state.selectedLinkId = null;
				}
			}
			this.ctx.viewport.scheduleRender();
		} else if (mode === 'link') {
			const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, wx, wy);
			if (captureHit) {
				this.linkDrag = {
					fromId: captureHit.id,
					currentWorld: { x: wx, y: wy },
					targetId: null,
					invalidTargetId: null
				};
				this.state.selectedLinkId = null;
			} else {
				const linkHit = findLinkAt(
					this.ctx.doc.links,
					this.ctx.doc.captureById,
					this.state.camera,
					wx,
					wy
				);
				this.state.selectedLinkId = linkHit ? linkHit.id : null;
				this.state.selectedCaptureIds = [];
				this.state.selectedImageIds = [];
			}
			this.ctx.viewport.scheduleRender();
		} else if (mode === 'write') {
			const pt: Point = { x: wx, y: wy, pressure: this.getPressure(e) };
			this.strokeSmoother = new StrokeSmoother();
			const initialPoints = this.strokeSmoother.start(pt, e.timeStamp);
			const penWidth = this.state.penWidth;
			this.activeStroke = {
				id: crypto.randomUUID(),
				points: initialPoints,
				bounds: computeBounds(initialPoints, penWidth),
				color: STROKE_COLOR,
				baseWidth: penWidth
			};
			this.ctx.viewport.scheduleRender();
		} else if (mode === 'erase') {
			this.isErasing = true;
			this.eraseSnapshotTaken = false;
			this.eraseAt(wx, wy);
		} else {
			this.state.draftCaptureRect = null;
			this.selectionStart = { x: wx, y: wy };
			this.selectionRect = { x: wx, y: wy, width: 0, height: 0 };
			this.ctx.viewport.scheduleRender();
		}
	};

	handlePointerMove = (e: PointerEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;

		if (this.activePointerId === null) {
			const effectiveMode = this.state.effectiveMode;
			if (effectiveMode !== 'select' && effectiveMode !== 'link') {
				if (
					this.state.hoveredCaptureId !== null ||
					this.state.hoveredImageId !== null ||
					this.state.hoveredLinkId !== null
				) {
					this.state.hoveredCaptureId = null;
					this.state.hoveredImageId = null;
					this.state.hoveredLinkId = null;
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
			const nextCaptureHover = captureHit ? captureHit.id : null;
			const nextImageHover = imageHit ? imageHit.id : null;
			const nextLinkHover = linkHit ? linkHit.id : null;
			if (
				nextCaptureHover !== this.state.hoveredCaptureId ||
				nextImageHover !== this.state.hoveredImageId ||
				nextLinkHover !== this.state.hoveredLinkId
			) {
				this.state.hoveredCaptureId = nextCaptureHover;
				this.state.hoveredImageId = nextImageHover;
				this.state.hoveredLinkId = nextLinkHover;
				this.ctx.viewport.scheduleRender();
			}
			return;
		}

		if (this.activePointerId !== e.pointerId) return;

		const { sx, sy, wx, wy } = this.getCanvasPoint(e);

		if (this.linkDrag) {
			this.updateLinkDragTarget(wx, wy);
			this.ctx.viewport.scheduleRender();
			return;
		}

		if (this.draggingGroup) {
			this.applyGroupDrag(this.draggingGroup, wx, wy);
			return;
		}

		if (this.state.isPanning && this.panLastScreen) {
			const dx = sx - this.panLastScreen.x;
			const dy = sy - this.panLastScreen.y;
			const camera = this.state.camera;
			this.state.camera = {
				...camera,
				x: camera.x - dx / camera.zoom,
				y: camera.y - dy / camera.zoom
			};
			this.panLastScreen = { x: sx, y: sy };
			this.ctx.viewport.scheduleRender();
			return;
		}

		if (this.activeStroke && this.strokeSmoother) {
			const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
			const samples = coalesced.length > 0 ? coalesced : [e];
			const minSpacing = MIN_STROKE_SCREEN_SPACING / this.state.camera.zoom;
			let added = false;

			for (const sample of samples) {
				const pos = sample === e ? { wx, wy } : this.getCanvasPoint(sample);
				const modeled = this.strokeSmoother.update(
					{ x: pos.wx, y: pos.wy, pressure: this.getPressure(sample) },
					sample.timeStamp,
					minSpacing
				);
				if (modeled.length > 0) {
					this.activeStroke.points.push(...modeled);
					added = true;
				}
			}

			if (added) {
				this.ctx.viewport.scheduleRender();
			}
			return;
		}

		if (this.isErasing) {
			this.eraseAt(wx, wy);
			return;
		}

		if (this.selectionStart) {
			this.selectionRect = normalizeRect(this.selectionStart.x, this.selectionStart.y, wx, wy);
			this.ctx.viewport.scheduleRender();
		}
	};

	finishPointer = (e: PointerEvent): void => {
		if (this.activePointerId !== e.pointerId) return;
		this.tryReleasePointerCapture(this.ctx.viewport.canvas, e.pointerId);
		this.activePointerId = null;

		if (this.linkDrag) {
			const drag = this.linkDrag;
			this.linkDrag = null;
			if (drag.targetId) {
				this.ctx.createLink(drag.fromId, drag.targetId);
			} else {
				this.ctx.viewport.scheduleRender();
			}
			return;
		}

		if (this.draggingGroup) {
			if (e.type === 'pointercancel') {
				this.cancelGroupDragState(this.draggingGroup);
			} else {
				this.finishGroupDragState(this.draggingGroup);
			}
			return;
		}

		if (this.state.isPanning) {
			this.state.isPanning = false;
			this.panLastScreen = null;
			this.ctx.persistence.schedulePersist('camera');
			return;
		}

		if (this.isErasing) {
			this.isErasing = false;
			this.eraseSnapshotTaken = false;
			return;
		}

		if (this.activeStroke) {
			if (this.strokeSmoother) {
				const tail = this.strokeSmoother.finish(MIN_STROKE_SCREEN_SPACING / this.state.camera.zoom);
				if (tail.length > 0) {
					this.activeStroke.points.push(...tail);
				}
				this.strokeSmoother = null;
			}
			this.ctx.doc.pushUndoSnapshot();
			this.activeStroke.bounds = computeBounds(
				this.activeStroke.points,
				this.activeStroke.baseWidth
			);
			const committedStroke = this.activeStroke;
			this.ctx.doc.addStroke(committedStroke);
			this.activeStroke = null;
			this.ctx.persistence.markStrokesDirty([committedStroke.id]);
			this.ctx.viewport.scheduleRender();
			this.ctx.persistence.schedulePersist('strokes');
			return;
		}

		if (this.selectionStart && this.selectionRect) {
			const finalRect = this.selectionRect;
			this.selectionStart = null;
			this.selectionRect = null;
			this.ctx.viewport.scheduleRender();

			if (finalRect.width >= MIN_CAPTURE_SIZE && finalRect.height >= MIN_CAPTURE_SIZE) {
				this.ctx.createCaptureFromRect(finalRect, { animateFrom: finalRect });
			} else {
				const captureHit = findCaptureGroupAt(this.ctx.doc.captureGroups, finalRect.x, finalRect.y);
				if (captureHit) {
					this.state.selectedCaptureIds = [captureHit.id];
					this.state.selectedImageIds = [];
				} else {
					const imageHit = findImageAt(this.ctx.doc.images, finalRect.x, finalRect.y);
					this.state.selectedCaptureIds = [];
					this.state.selectedImageIds = imageHit ? [imageHit.id] : [];
				}
				this.ctx.viewport.scheduleRender();
			}
		}
	};
}
