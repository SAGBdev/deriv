import {
	computeBounds,
	normalizeRect,
	pointNearStroke,
	rectsIntersect,
	screenToWorld,
	shrinkRectToStrokes,
	zoomAtPoint
} from '#lib/canvas/camera.ts';
import { StrokeSmoother } from '#lib/canvas/smoother.ts';
import type { StorageSlice } from '#lib/canvas/storage.ts';
import type { Camera, CanvasMode, Point, Rect, Stroke } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import {
	browserHasOpenNativeDialog,
	browserHasTextSelection,
	browserPrefersReducedMotion,
	type ViewportRect
} from './canvas-viewport-adapter.ts';
import { computeLinkCurve, distanceToLinkCurve, isPointWithinCurveBounds } from './graph.ts';
import { isInteractiveControlTarget, isTypingTarget, resolveWorkspaceCommand } from './keyboard.ts';
import {
	MIN_CAPTURE_SIZE,
	type CanvasControllerHost,
	type CanvasImage,
	type CaptureGroup,
	type CaptureLink,
	type GroupDragState,
	type LinkDragState,
	type ShrinkAnim
} from './types.ts';

const STROKE_COLOR = '#171614';
const CAPTURE_PADDING = 16;
const ERASER_SCREEN_RADIUS = 12;
const MIN_STROKE_SCREEN_SPACING = 1.5;
export const MIN_CAMERA_ZOOM = 0.1;
export const MAX_CAMERA_ZOOM = 8;
const ZOOM_IN_STEP = 1.25;
const ZOOM_OUT_STEP = 0.8;
const ZOOM_ANNOUNCE_DEBOUNCE_MS = 150;
const DRAFT_DEFAULT_MIN_WIDTH = 200;
const DRAFT_DEFAULT_MAX_WIDTH = 360;
const DRAFT_DEFAULT_MIN_HEIGHT = 120;
const DRAFT_DEFAULT_MAX_HEIGHT = 200;
const DRAFT_MIN_SCREEN_SIZE = 32;

export interface InputRenderOverlayState {
	activeStroke: Stroke | null;
	linkDrag: LinkDragState | null;
	shrinkAnims: Record<string, ShrinkAnim | undefined>;
	selectionRect: Rect | null;
	draggedStrokeOffset: { strokeIds: ReadonlySet<string>; dx: number; dy: number } | null;
}

export interface CanvasInputMutableState {
	mode: CanvasMode;
	readonly effectiveMode: CanvasMode;
	penWidth: number;
	camera: Camera;
	spacePressed: boolean;
	ctrlPressed: boolean;
	isPanning: boolean;
	selectedCaptureIds: string[];
	readonly selectedCaptureSet: ReadonlySet<string>;
	selectedImageIds: string[];
	readonly selectedImageSet: ReadonlySet<string>;
	selectedLinkId: string | null;
	hoveredCaptureId: string | null;
	hoveredImageId: string | null;
	hoveredLinkId: string | null;
	readonly hasSelection: boolean;
	openChainId: string | null;
	zoomedChainId: string | null;
	movingCaptureId: string | null;
	linkingFromCaptureId: string | null;
	draftCaptureRect: Rect | null;
	isDragOver: boolean;
}

export interface CanvasInputViewportPort {
	readonly canvas: Element | null;
	hasCanvas: () => boolean;
	isEventTargetCanvas: (target: EventTarget | null) => boolean;
	refreshCanvasRect: () => void;
	getCanvasRect: () => ViewportRect;
	getStageSize?: () => { width: number; height: number };
	fitRects: (rects: readonly Rect[]) => Camera | null;
	scheduleRender: () => void;
}

export interface CanvasInputPersistencePort {
	schedulePersist: (...slices: StorageSlice[]) => void;
	markStrokesDirty: (ids: Iterable<string>) => void;
	markStrokesDeleted: (ids: Iterable<string>) => void;
	markImagesDirty: (ids: Iterable<string>) => void;
}

export type CanvasInputHostPort = Pick<
	CanvasControllerHost,
	| 'getActiveModelSummary'
	| 'isSettingsOpen'
	| 'closeSettings'
	| 'isModalOpen'
	| 'areSingleKeyShortcutsEnabled'
	| 'requestClear'
	| 'toggleSidebar'
	| 'hasOpenNativeDialog'
	| 'prefersReducedMotion'
	| 'hasTextSelection'
>;

export interface CanvasInputStateContext {
	doc: CanvasDocumentState;
	state: CanvasInputMutableState;
	viewport: CanvasInputViewportPort;
	persistence: CanvasInputPersistencePort;
	host: CanvasInputHostPort;
	runCaptureGroup: (group: CaptureGroup) => Promise<void>;
	nudgeCapture: (id: string, dx: number, dy: number) => void;
	toggleCapturePopover: (id: string) => void;
	undo: () => void;
	redo: () => void;
	pasteCopiedCaptures: () => void;
	addCanvasImage: (blob: Blob, anchorWorld?: { x: number; y: number }) => Promise<void>;
	deleteSelectedCaptureGroups: () => void;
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
	private hiddenCaptureIds: string[] = [];
	private shrinkAnims: Record<string, ShrinkAnim | undefined> = {};
	private activePointerId: number | null = null;
	private panLastScreen: { x: number; y: number } | null = null;
	private draggingGroup: GroupDragState | null = null;
	private linkDrag: LinkDragState | null = null;
	private lastHandleDragMoved = false;
	private lastLinkDragStart: { x: number; y: number } | null = null;
	private lastLinkDragMoved = false;
	private zoomAnnounceTimer: ReturnType<typeof setTimeout> | null = null;

	private readonly ctx: CanvasInputStateContext;

	constructor(ctx: CanvasInputStateContext) {
		this.ctx = ctx;
	}

	private get state(): CanvasInputMutableState {
		return this.ctx.state;
	}

	getRenderOverlayState(): InputRenderOverlayState {
		return {
			activeStroke: this.activeStroke,
			linkDrag: this.linkDrag,
			shrinkAnims: this.shrinkAnims,
			selectionRect: this.selectionRect ?? this.state.draftCaptureRect,
			draggedStrokeOffset:
				this.draggingGroup &&
				this.draggingGroup.moved &&
				this.draggingGroup.origStrokes.length > 0 &&
				(this.draggingGroup.offsetX !== 0 || this.draggingGroup.offsetY !== 0)
					? {
							strokeIds: this.draggingGroup.draggedStrokeIds,
							dx: this.draggingGroup.offsetX,
							dy: this.draggingGroup.offsetY
						}
					: null
		};
	}

	clearHiddenCaptureIds(): void {
		this.hiddenCaptureIds = [];
	}

	clearShrinkAnim(id: string): void {
		delete this.shrinkAnims[id];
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
		this.hiddenCaptureIds = [];
		for (const id of Object.keys(this.shrinkAnims)) {
			delete this.shrinkAnims[id];
		}
		this.clearZoomAnnounceTimer();
	}

	dispose(): void {
		this.clearZoomAnnounceTimer();
	}

	private clearZoomAnnounceTimer(): void {
		if (this.zoomAnnounceTimer !== null) {
			clearTimeout(this.zoomAnnounceTimer);
			this.zoomAnnounceTimer = null;
		}
	}

	private announceZoomDebounced(message: string): void {
		this.clearZoomAnnounceTimer();
		this.zoomAnnounceTimer = setTimeout(() => {
			this.zoomAnnounceTimer = null;
			this.ctx.announce(message);
		}, ZOOM_ANNOUNCE_DEBOUNCE_MS);
	}

	private getViewportCenter(): { x: number; y: number; width: number; height: number } {
		const size = this.ctx.viewport.getStageSize?.();
		const rect = this.ctx.viewport.getCanvasRect();
		const width = size && size.width > 0 ? size.width : rect.width > 0 ? rect.width : 800;
		const height = size && size.height > 0 ? size.height : rect.height > 0 ? rect.height : 600;
		return { x: width / 2, y: height / 2, width, height };
	}

	createCaptureFromRect = (
		rect: Rect,
		options?: { animateFrom?: Rect | null; announceMessage?: string }
	): CaptureGroup | null => {
		if (rect.width < MIN_CAPTURE_SIZE || rect.height < MIN_CAPTURE_SIZE) {
			return null;
		}
		const intersectsImage = this.ctx.doc.images.some((img) => rectsIntersect(img.rect, rect));
		if (intersectsImage) {
			const group: CaptureGroup = {
				id: crypto.randomUUID(),
				rect: { ...rect },
				modelLabel: this.ctx.host.getActiveModelSummary(),
				modelOverride: null,
				latex: '',
				comment: '',
				ocrNote: null,
				ocrError: null,
				ocrProgress: null,
				isRecognizing: true,
				open: false,
				zoomed: false,
				copied: false
			};
			const reactiveGroup = this.ctx.doc.addCaptureGroup(group);
			this.state.selectedCaptureIds = [group.id];
			this.state.selectedImageIds = [];
			this.ctx.viewport.scheduleRender();
			this.ctx.persistence.schedulePersist('captures');
			void this.ctx.runCaptureGroup(reactiveGroup);
			this.ctx.announce(options?.announceMessage ?? 'Created capture region and started OCR.');
			return reactiveGroup;
		}

		const tightRect = shrinkRectToStrokes(this.ctx.doc.strokes, rect);
		if (!tightRect) {
			return null;
		}

		const paddedRect: Rect = {
			x: tightRect.x - CAPTURE_PADDING,
			y: tightRect.y - CAPTURE_PADDING,
			width: tightRect.width + CAPTURE_PADDING * 2,
			height: tightRect.height + CAPTURE_PADDING * 2
		};
		const group: CaptureGroup = {
			id: crypto.randomUUID(),
			rect: paddedRect,
			modelLabel: this.ctx.host.getActiveModelSummary(),
			modelOverride: null,
			latex: '',
			comment: '',
			ocrNote: null,
			ocrError: null,
			ocrProgress: null,
			isRecognizing: true,
			open: false,
			zoomed: false,
			copied: false
		};
		const reactiveGroup = this.ctx.doc.addCaptureGroup(group);
		this.state.selectedCaptureIds = [group.id];
		this.state.selectedImageIds = [];
		const animateFrom = options?.animateFrom ?? rect;
		if (animateFrom && !(this.ctx.host.prefersReducedMotion ?? browserPrefersReducedMotion)()) {
			this.shrinkAnims[group.id] = {
				from: animateFrom,
				to: paddedRect,
				start: performance.now(),
				duration: 180
			};
		}
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('captures');
		void this.ctx.runCaptureGroup(reactiveGroup);
		this.ctx.announce(options?.announceMessage ?? 'Created capture region and started OCR.');
		return reactiveGroup;
	};

	captureSelectedOrStartDraft = (): CaptureGroup | null => {
		const selectedImages = this.ctx.doc.images.filter((img) =>
			this.state.selectedImageSet.has(img.id)
		);
		if (selectedImages.length > 0) {
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			for (const img of selectedImages) {
				if (img.rect.x < minX) minX = img.rect.x;
				if (img.rect.y < minY) minY = img.rect.y;
				if (img.rect.x + img.rect.width > maxX) maxX = img.rect.x + img.rect.width;
				if (img.rect.y + img.rect.height > maxY) maxY = img.rect.y + img.rect.height;
			}
			this.state.draftCaptureRect = null;
			return this.createCaptureFromRect(
				{ x: minX, y: minY, width: maxX - minX, height: maxY - minY },
				{
					animateFrom: null,
					announceMessage: 'Captured selected image and started OCR.'
				}
			);
		}

		this.state.mode = 'capture';
		this.state.movingCaptureId = null;
		this.state.linkingFromCaptureId = null;

		const { x: centerX, y: centerY, width, height } = this.getViewportCenter();
		const boxScreenW = Math.min(
			Math.max(width * 0.4, DRAFT_DEFAULT_MIN_WIDTH),
			Math.min(DRAFT_DEFAULT_MAX_WIDTH, Math.max(DRAFT_MIN_SCREEN_SIZE, width - 32))
		);
		const boxScreenH = Math.min(
			Math.max(height * 0.28, DRAFT_DEFAULT_MIN_HEIGHT),
			Math.min(DRAFT_DEFAULT_MAX_HEIGHT, Math.max(DRAFT_MIN_SCREEN_SIZE, height - 32))
		);
		const worldCenter = screenToWorld(centerX, centerY, this.state.camera);
		const worldW = Math.max(MIN_CAPTURE_SIZE * 2, boxScreenW / this.state.camera.zoom);
		const worldH = Math.max(MIN_CAPTURE_SIZE * 2, boxScreenH / this.state.camera.zoom);
		this.state.draftCaptureRect = {
			x: worldCenter.x - worldW / 2,
			y: worldCenter.y - worldH / 2,
			width: worldW,
			height: worldH
		};
		this.ctx.viewport.scheduleRender();
		this.ctx.announce(
			'Draft capture box placed. Use arrow keys to move, Shift plus arrow keys to resize, Enter to run OCR, or Escape to cancel.'
		);
		return null;
	};

	nudgeDraftCapture = (screenDx: number, screenDy: number): void => {
		const rect = this.state.draftCaptureRect;
		if (!rect) return;
		const zoom = this.state.camera.zoom;
		this.state.draftCaptureRect = {
			...rect,
			x: rect.x + screenDx / zoom,
			y: rect.y + screenDy / zoom
		};
		this.ctx.viewport.scheduleRender();
		const direction = screenDy < 0 ? 'up' : screenDy > 0 ? 'down' : screenDx < 0 ? 'left' : 'right';
		this.ctx.announce(`Moved capture box ${direction}.`);
	};

	resizeDraftCapture = (screenDw: number, screenDh: number): void => {
		const rect = this.state.draftCaptureRect;
		if (!rect) return;
		const zoom = this.state.camera.zoom;
		const minWorldSize = Math.max(MIN_CAPTURE_SIZE * 2, DRAFT_MIN_SCREEN_SIZE / zoom);
		const nextWidth = Math.max(minWorldSize, rect.width + screenDw / zoom);
		const nextHeight = Math.max(minWorldSize, rect.height + screenDh / zoom);
		if (nextWidth === rect.width && nextHeight === rect.height) {
			this.ctx.announce('Capture box is at minimum size.');
			return;
		}
		this.state.draftCaptureRect = {
			x: rect.x - (nextWidth - rect.width) / 2,
			y: rect.y - (nextHeight - rect.height) / 2,
			width: nextWidth,
			height: nextHeight
		};
		this.ctx.viewport.scheduleRender();
		const action =
			screenDw > 0 ? 'wider' : screenDw < 0 ? 'narrower' : screenDh > 0 ? 'taller' : 'shorter';
		this.ctx.announce(`Resized capture box ${action}.`);
	};

	commitDraftCapture = (): CaptureGroup | null => {
		const rect = this.state.draftCaptureRect;
		if (!rect) return null;
		const group = this.createCaptureFromRect(rect, { animateFrom: rect });
		if (group) {
			this.state.draftCaptureRect = null;
			this.ctx.viewport.scheduleRender();
			return group;
		}
		this.ctx.announce(
			'No strokes or image found in the capture box. Move or resize the box over math before running OCR.'
		);
		return null;
	};

	cancelDraftCapture = (announceCancel = true): void => {
		if (this.state.draftCaptureRect === null) return;
		this.state.draftCaptureRect = null;
		this.ctx.viewport.scheduleRender();
		if (announceCancel) this.ctx.announce('Cancelled draft capture box.');
	};

	toggleMoveMode = (id: string): void => {
		if (this.state.movingCaptureId === id) {
			this.exitMoveMode();
			return;
		}
		if (!this.ctx.doc.captureGroups.some((g) => g.id === id)) return;
		this.state.linkingFromCaptureId = null;
		this.selectCapture(id);
		this.state.movingCaptureId = id;
		this.ctx.announce(
			'Move mode active. Use arrow keys or directional buttons to move capture. Press Enter or Escape to finish.'
		);
	};

	exitMoveMode = (announceExit = true): void => {
		if (this.state.movingCaptureId === null) return;
		this.state.movingCaptureId = null;
		if (announceExit) this.ctx.announce('Exited move mode.');
	};

	toggleLinkPicker = (fromId: string): void => {
		if (this.state.linkingFromCaptureId === fromId) {
			this.cancelLinkPicker();
			return;
		}
		if (!this.ctx.doc.captureGroups.some((g) => g.id === fromId)) return;
		this.state.movingCaptureId = null;
		this.selectCapture(fromId);
		this.state.linkingFromCaptureId = fromId;
		const targets = this.ctx.doc.captureGroups.filter((g) =>
			this.ctx.doc.canCreateLink(fromId, g.id)
		);
		this.ctx.announce(
			targets.length > 0
				? `Link mode active. ${targets.length} target ${targets.length === 1 ? 'capture' : 'captures'} available. Choose a target or click a capture on the canvas.`
				: 'Link mode active. No other eligible captures available to link.'
		);
	};

	cancelLinkPicker = (announceCancel = true): void => {
		if (this.state.linkingFromCaptureId === null) return;
		this.state.linkingFromCaptureId = null;
		if (announceCancel) this.ctx.announce('Cancelled link selection.');
	};

	completeLinkSelection = (toId: string): boolean => {
		const fromId = this.state.linkingFromCaptureId;
		if (!fromId) return false;
		const created = this.createLink(fromId, toId);
		this.state.linkingFromCaptureId = null;
		if (created) this.ctx.announce('Linked captures into a derivation chain.');
		return created;
	};

	createLink = (fromId: string, toId: string, label = ''): boolean => {
		if (!this.ctx.doc.canCreateLink(fromId, toId)) return false;
		const joined = this.ctx.doc.createLink(fromId, toId, label);
		if (joined) this.state.openChainId = joined.id;
		this.state.selectedLinkId = null;
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
		return true;
	};

	deleteLink = (linkId: string): void => {
		if (!this.ctx.doc.deleteLink(linkId)) return;
		if (this.state.selectedLinkId === linkId) this.state.selectedLinkId = null;
		this.syncOpenChainState();
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
	};

	unlinkCapture = (captureId: string): void => {
		if (!this.ctx.doc.unlinkCapture(captureId)) return;
		this.pruneActiveModes();
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
	};

	private setCamera(next: Camera): void {
		this.state.camera = next;
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('camera');
	}

	panBy = (screenDx: number, screenDy: number): void => {
		this.setCamera({
			...this.state.camera,
			x: this.state.camera.x + screenDx / this.state.camera.zoom,
			y: this.state.camera.y + screenDy / this.state.camera.zoom
		});
	};

	private zoomByFactor(factor: number): void {
		const { x: centerX, y: centerY } = this.getViewportCenter();
		const nextCamera = zoomAtPoint(
			this.state.camera,
			centerX,
			centerY,
			factor,
			MIN_CAMERA_ZOOM,
			MAX_CAMERA_ZOOM
		);
		if (nextCamera === this.state.camera) {
			const limitPercent = Math.round((factor > 1 ? MAX_CAMERA_ZOOM : MIN_CAMERA_ZOOM) * 100);
			this.announceZoomDebounced(`Zoom at ${limitPercent}% limit.`);
			return;
		}
		this.setCamera(nextCamera);
		this.announceZoomDebounced(`Zoom ${Math.round(nextCamera.zoom * 100)}%.`);
	}

	zoomIn = (): void => {
		this.zoomByFactor(ZOOM_IN_STEP);
	};

	zoomOut = (): void => {
		this.zoomByFactor(ZOOM_OUT_STEP);
	};

	resetView = (): void => {
		this.clearZoomAnnounceTimer();
		this.ctx.announce('Canvas view reset to 100%.');
		this.setCamera({ x: 0, y: 0, zoom: 1 });
	};

	fitAllContent = (): void => {
		const rects = this.ctx.doc.getAllContentRects();
		if (rects.length === 0) {
			if (this.ctx.viewport.hasCanvas()) this.resetView();
			return;
		}
		const fitted = this.ctx.viewport.fitRects(rects);
		if (fitted) this.setCamera(fitted);
	};

	focusCapture = (id: string): void => {
		const group = this.ctx.doc.captureById.get(id);
		const fitted = group ? this.ctx.viewport.fitRects([group.rect]) : null;
		if (!group || !fitted) return;
		this.state.selectedCaptureIds = [group.id];
		this.state.selectedImageIds = [];
		this.state.selectedLinkId = null;
		this.state.openChainId = null;
		group.open = true;
		this.setCamera(fitted);
	};

	focusChain = (chainId: string): void => {
		const chain = this.ctx.doc.chains.find((c) => c.id === chainId);
		const fitted = chain ? this.ctx.viewport.fitRects([chain.bounds]) : null;
		if (!chain || !fitted) return;
		this.state.openChainId = chain.id;
		this.state.selectedCaptureIds = [...chain.orderedIds];
		this.state.selectedImageIds = [];
		this.state.selectedLinkId = null;
		this.setCamera(fitted);
	};

	selectCapture = (id: string): void => {
		if (!this.state.selectedCaptureSet.has(id)) this.state.selectedCaptureIds = [id];
		this.state.selectedImageIds = [];
		this.state.selectedLinkId = null;
		this.ctx.viewport.scheduleRender();
	};

	syncOpenChainState(): void {
		const validIds = new Set(this.ctx.doc.chains.map((c) => c.id));
		if (this.state.openChainId && !validIds.has(this.state.openChainId))
			this.state.openChainId = null;
		if (this.state.zoomedChainId && !validIds.has(this.state.zoomedChainId))
			this.state.zoomedChainId = null;
	}

	pruneActiveModes(): void {
		const groups = this.ctx.doc.captureGroups;
		if (this.state.movingCaptureId && !groups.some((g) => g.id === this.state.movingCaptureId))
			this.state.movingCaptureId = null;
		if (
			this.state.linkingFromCaptureId &&
			!groups.some((g) => g.id === this.state.linkingFromCaptureId)
		)
			this.state.linkingFromCaptureId = null;
		if (
			this.state.selectedLinkId &&
			!this.ctx.doc.links.some((l) => l.id === this.state.selectedLinkId)
		)
			this.state.selectedLinkId = null;
		this.syncOpenChainState();
	}

	clearUiSelectionState(): void {
		this.state.selectedImageIds = [];
		this.state.hoveredImageId = null;
		this.state.selectedCaptureIds = [];
		this.state.selectedLinkId = null;
		this.state.hoveredLinkId = null;
		this.state.openChainId = null;
		this.state.zoomedChainId = null;
		this.state.movingCaptureId = null;
		this.state.linkingFromCaptureId = null;
		this.state.draftCaptureRect = null;
	}

	toggleChainPopover = (chainId: string): void => {
		if (this.state.openChainId === chainId) {
			this.state.openChainId = null;
			if (this.state.zoomedChainId === chainId) this.state.zoomedChainId = null;
		} else {
			this.state.openChainId = chainId;
		}
	};

	closeChainPopover = (): void => {
		this.state.openChainId = null;
		this.state.zoomedChainId = null;
	};

	toggleChainZoom = (chainId: string): void => {
		if (this.state.zoomedChainId === chainId) {
			this.state.zoomedChainId = null;
		} else {
			this.state.openChainId = chainId;
			this.state.zoomedChainId = chainId;
		}
	};

	closePopover = (id?: string): void => {
		let changed = this.ctx.doc.closeCapturePopovers(id);
		if (
			id === undefined &&
			(this.state.openChainId !== null || this.state.zoomedChainId !== null)
		) {
			this.state.openChainId = null;
			this.state.zoomedChainId = null;
			changed = true;
		}
		if (changed) this.ctx.viewport.scheduleRender();
	};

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

	findCaptureGroupAt(wx: number, wy: number): CaptureGroup | undefined {
		const groups = this.ctx.doc.captureGroups;
		for (let i = groups.length - 1; i >= 0; i--) {
			const g = groups[i];
			if (
				wx >= g.rect.x &&
				wx <= g.rect.x + g.rect.width &&
				wy >= g.rect.y &&
				wy <= g.rect.y + g.rect.height
			) {
				return g;
			}
		}
		return undefined;
	}

	findImageAt(wx: number, wy: number): CanvasImage | undefined {
		const images = this.ctx.doc.images;
		for (let i = images.length - 1; i >= 0; i--) {
			const img = images[i];
			if (
				wx >= img.rect.x &&
				wx <= img.rect.x + img.rect.width &&
				wy >= img.rect.y &&
				wy <= img.rect.y + img.rect.height
			) {
				return img;
			}
		}
		return undefined;
	}

	findLinkAt(wx: number, wy: number): CaptureLink | undefined {
		const camera = this.state.camera;
		const threshold = 10 / camera.zoom;
		const edgePad = 5 / camera.zoom;
		let closest: CaptureLink | undefined;
		let closestDist = threshold;
		const captureById = this.ctx.doc.captureById;
		for (const link of this.ctx.doc.links) {
			const fromGroup = captureById.get(link.fromId);
			const toGroup = captureById.get(link.toId);
			if (!fromGroup || !toGroup) continue;
			const curve = computeLinkCurve(fromGroup.rect, toGroup.rect, edgePad);
			if (!isPointWithinCurveBounds(wx, wy, curve, closestDist)) continue;
			const dist = distanceToLinkCurve(wx, wy, curve);
			if (dist <= closestDist) {
				closestDist = dist;
				closest = link;
			}
		}
		return closest;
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
			imageItems: images.map((img) => ({ id: img.id, image: img, origRect: { ...img.rect } })),
			origStrokes,
			draggedStrokeIds,
			offsetX: 0,
			offsetY: 0,
			toggleOnClick,
			undoTaken: false,
			moved: false
		};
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
		for (const item of state.imageItems) {
			item.image.rect = {
				x: item.origRect.x + dx,
				y: item.origRect.y + dy,
				width: item.origRect.width,
				height: item.origRect.height
			};
		}
		if (state.imageItems.length > 0) {
			this.ctx.doc.bumpBaseSceneVersion();
		}
		for (const item of state.items) {
			item.group.rect = {
				x: item.origRect.x + dx,
				y: item.origRect.y + dy,
				width: item.origRect.width,
				height: item.origRect.height
			};
		}
		if (state.origStrokes.length > 0 && state.moved) {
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
			if (state.imageItems.length > 0) {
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
		for (const item of state.imageItems) {
			item.image.rect = { ...item.origRect };
		}
		if (state.imageItems.length > 0 || state.origStrokes.length > 0) {
			this.ctx.doc.bumpBaseSceneVersion();
		}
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
		const hit = this.findCaptureGroupAt(wx, wy);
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
			if (this.createLink(drag.fromId, drag.targetId)) {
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
		const hit = this.findCaptureGroupAt(wx, wy);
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
			const captureHit = this.findCaptureGroupAt(wx, wy);
			this.tryReleasePointerCapture(this.ctx.viewport.canvas, e.pointerId);
			this.activePointerId = null;
			if (captureHit && this.ctx.doc.canCreateLink(linkingFromId, captureHit.id)) {
				this.completeLinkSelection(captureHit.id);
			} else {
				this.cancelLinkPicker();
			}
			return;
		}

		const runSync = this.ctx.flushSync ?? ((fn: () => void) => fn());
		const mode = this.state.mode;

		if (mode === 'select' || e.ctrlKey || e.metaKey) {
			const captureHit = this.findCaptureGroupAt(wx, wy);
			const imageHit = captureHit ? undefined : this.findImageAt(wx, wy);
			const isMultiModifier = e.ctrlKey || e.metaKey || e.shiftKey;
			if (captureHit) {
				let toggleOnClick: { kind: 'capture' | 'image'; id: string } | null = null;
				runSync(() => {
					if (isMultiModifier) {
						if (this.state.selectedCaptureSet.has(captureHit.id)) {
							toggleOnClick = { kind: 'capture', id: captureHit.id };
						} else {
							this.state.selectedCaptureIds = [...this.state.selectedCaptureIds, captureHit.id];
						}
					} else if (!this.state.selectedCaptureSet.has(captureHit.id)) {
						this.state.selectedCaptureIds = [captureHit.id];
						this.state.selectedImageIds = [];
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
					{ x: wx, y: wy },
					toggleOnClick
				);
			} else if (imageHit) {
				let toggleOnClick: { kind: 'capture' | 'image'; id: string } | null = null;
				runSync(() => {
					if (isMultiModifier) {
						if (this.state.selectedImageSet.has(imageHit.id)) {
							toggleOnClick = { kind: 'image', id: imageHit.id };
						} else {
							this.state.selectedImageIds = [...this.state.selectedImageIds, imageHit.id];
						}
					} else if (!this.state.selectedImageSet.has(imageHit.id)) {
						this.state.selectedImageIds = [imageHit.id];
						this.state.selectedCaptureIds = [];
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
					{ x: wx, y: wy },
					toggleOnClick
				);
			} else {
				const linkHit = this.findLinkAt(wx, wy);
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
			const captureHit = this.findCaptureGroupAt(wx, wy);
			if (captureHit) {
				this.linkDrag = {
					fromId: captureHit.id,
					currentWorld: { x: wx, y: wy },
					targetId: null,
					invalidTargetId: null
				};
				this.state.selectedLinkId = null;
			} else {
				const linkHit = this.findLinkAt(wx, wy);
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
			const captureHit = this.findCaptureGroupAt(wx, wy);
			const imageHit =
				effectiveMode === 'select' && !captureHit ? this.findImageAt(wx, wy) : undefined;
			const linkHit = !captureHit && !imageHit ? this.findLinkAt(wx, wy) : undefined;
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
				this.createLink(drag.fromId, drag.targetId);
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
				this.createCaptureFromRect(finalRect, { animateFrom: finalRect });
			} else {
				const captureHit = this.findCaptureGroupAt(finalRect.x, finalRect.y);
				if (captureHit) {
					this.state.selectedCaptureIds = [captureHit.id];
					this.state.selectedImageIds = [];
				} else {
					const imageHit = this.findImageAt(finalRect.x, finalRect.y);
					this.state.selectedCaptureIds = [];
					this.state.selectedImageIds = imageHit ? [imageHit.id] : [];
				}
				this.ctx.viewport.scheduleRender();
			}
		}
	};

	handleWheel = (e: WheelEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;
		e.preventDefault();
		const rect = this.ctx.viewport.getCanvasRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const zoomFactor = Math.exp(-e.deltaY * 0.0015);
		this.state.camera = zoomAtPoint(this.state.camera, sx, sy, zoomFactor);
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('camera');
	};

	private extractImageFile(dataTransfer: DataTransfer | null): File | null {
		if (!dataTransfer) return null;
		if (dataTransfer.items) {
			for (const item of dataTransfer.items) {
				if (item.kind === 'file' && item.type.startsWith('image/')) {
					const file = item.getAsFile();
					if (file) return file;
				}
			}
		}
		if (dataTransfer.files) {
			for (const file of dataTransfer.files) {
				if (file.type.startsWith('image/')) {
					return file;
				}
			}
		}
		return null;
	}

	handlePaste = (e: ClipboardEvent): void => {
		if (isTypingTarget(e.target)) return;
		const file = this.extractImageFile(e.clipboardData);
		if (file) {
			e.preventDefault();
			void this.ctx.addCanvasImage(file);
			return;
		}
		if (this.ctx.doc.hasCopiedCaptures()) {
			e.preventDefault();
			this.ctx.pasteCopiedCaptures();
		}
	};

	handleDragOver = (e: DragEvent): void => {
		if (!e.dataTransfer) return;
		const hasImage =
			Array.from(e.dataTransfer.items ?? []).some(
				(item) => item.kind === 'file' && item.type.startsWith('image/')
			) || Array.from(e.dataTransfer.files ?? []).some((file) => file.type.startsWith('image/'));
		if (!hasImage) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
		this.state.isDragOver = true;
	};

	handleDragLeave = (e: DragEvent): void => {
		const currentTarget = e.currentTarget;
		if (
			typeof HTMLElement !== 'undefined' &&
			typeof Node !== 'undefined' &&
			currentTarget instanceof HTMLElement &&
			e.relatedTarget instanceof Node &&
			currentTarget.contains(e.relatedTarget)
		) {
			return;
		}
		this.state.isDragOver = false;
	};

	handleDrop = (e: DragEvent): void => {
		this.state.isDragOver = false;
		const file = this.extractImageFile(e.dataTransfer);
		if (!file) return;
		e.preventDefault();
		const dropWorld = this.ctx.viewport.hasCanvas()
			? (() => {
					const canvasRect = this.ctx.viewport.getCanvasRect();
					return screenToWorld(
						e.clientX - canvasRect.left,
						e.clientY - canvasRect.top,
						this.state.camera
					);
				})()
			: undefined;
		void this.ctx.addCanvasImage(file, dropWorld);
	};

	handleKeyDown = (e: KeyboardEvent): void => {
		this.state.ctrlPressed = e.ctrlKey || e.metaKey;

		if (
			this.ctx.host.isModalOpen() ||
			(this.ctx.host.hasOpenNativeDialog ?? browserHasOpenNativeDialog)()
		) {
			return;
		}

		if (this.state.draftCaptureRect !== null && !isTypingTarget(e.target)) {
			const step = 24;
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				if (e.shiftKey) {
					this.resizeDraftCapture(0, -step);
				} else {
					this.nudgeDraftCapture(0, -step);
				}
				return;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				if (e.shiftKey) {
					this.resizeDraftCapture(0, step);
				} else {
					this.nudgeDraftCapture(0, step);
				}
				return;
			}
			if (e.key === 'ArrowLeft') {
				e.preventDefault();
				if (e.shiftKey) {
					this.resizeDraftCapture(-step, 0);
				} else {
					this.nudgeDraftCapture(-step, 0);
				}
				return;
			}
			if (e.key === 'ArrowRight') {
				e.preventDefault();
				if (e.shiftKey) {
					this.resizeDraftCapture(step, 0);
				} else {
					this.nudgeDraftCapture(step, 0);
				}
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				this.cancelDraftCapture();
				return;
			}
			if (
				e.key === 'Enter' &&
				!(
					typeof Element !== 'undefined' &&
					e.target instanceof Element &&
					e.target.closest('[data-draft-control]')
				)
			) {
				e.preventDefault();
				this.commitDraftCapture();
				return;
			}
		}

		const movingCaptureId = this.state.movingCaptureId;
		if (movingCaptureId !== null && !isTypingTarget(e.target)) {
			const nudgeStep = e.shiftKey ? 40 : 12;
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				this.ctx.nudgeCapture(movingCaptureId, 0, -nudgeStep);
				return;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				this.ctx.nudgeCapture(movingCaptureId, 0, nudgeStep);
				return;
			}
			if (e.key === 'ArrowLeft') {
				e.preventDefault();
				this.ctx.nudgeCapture(movingCaptureId, -nudgeStep, 0);
				return;
			}
			if (e.key === 'ArrowRight') {
				e.preventDefault();
				this.ctx.nudgeCapture(movingCaptureId, nudgeStep, 0);
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				this.exitMoveMode();
				return;
			}
			if (
				e.key === 'Enter' &&
				!(
					typeof Element !== 'undefined' &&
					e.target instanceof Element &&
					e.target.closest('[data-move-nudge]')
				)
			) {
				e.preventDefault();
				this.exitMoveMode();
				return;
			}
		}

		if (e.key === 'Escape') {
			e.preventDefault();
			if (this.state.linkingFromCaptureId !== null) {
				this.cancelLinkPicker();
				return;
			}
			if (this.ctx.host.isSettingsOpen()) {
				this.ctx.host.closeSettings();
				return;
			}
			if (this.draggingGroup) {
				this.cancelGroupDragState(this.draggingGroup);
				return;
			}
			if (this.linkDrag) {
				this.linkDrag = null;
				this.ctx.viewport.scheduleRender();
				return;
			}
			if (this.selectionStart || this.selectionRect) {
				this.selectionStart = null;
				this.selectionRect = null;
				this.ctx.viewport.scheduleRender();
				return;
			}
			if (this.state.zoomedChainId !== null) {
				this.state.zoomedChainId = null;
				return;
			}
			if (this.state.openChainId !== null) {
				this.state.openChainId = null;
				return;
			}
			const openGroups = this.ctx.doc.captureGroups.filter((g) => g.open || g.zoomed);
			if (openGroups.length > 0) {
				this.hiddenCaptureIds = openGroups.map((g) => g.id);
				this.closePopover();
			} else if (this.hiddenCaptureIds.length > 0) {
				const restoreSet: Record<string, true> = {};
				for (const id of this.hiddenCaptureIds) {
					restoreSet[id] = true;
				}
				for (const group of this.ctx.doc.captureGroups) {
					if (restoreSet[group.id]) {
						group.open = true;
					}
				}
				this.hiddenCaptureIds = [];
				this.ctx.viewport.scheduleRender();
			} else if (this.ctx.doc.captureGroups.length > 0) {
				for (const group of this.ctx.doc.captureGroups) {
					group.open = true;
				}
				this.ctx.viewport.scheduleRender();
			} else if (this.state.hasSelection) {
				this.state.selectedCaptureIds = [];
				this.state.selectedImageIds = [];
				this.state.selectedLinkId = null;
				this.ctx.viewport.scheduleRender();
			}
			return;
		}

		if (isTypingTarget(e.target)) return;

		const command = resolveWorkspaceCommand(e, {
			singleKeyShortcuts: this.ctx.host.areSingleKeyShortcutsEnabled?.() ?? true,
			isInteractiveTarget: isInteractiveControlTarget(e.target),
			isCanvasFocused: this.ctx.viewport.isEventTargetCanvas(e.target)
		});
		if (!command) return;

		switch (command.type) {
			case 'pan-hold':
				e.preventDefault();
				this.state.spacePressed = true;
				break;
			case 'pan':
				e.preventDefault();
				this.panBy(command.dx, command.dy);
				break;
			case 'canvas-capture':
				if (this.state.effectiveMode !== 'capture') return;
				e.preventDefault();
				this.captureSelectedOrStartDraft();
				break;
			case 'undo':
				e.preventDefault();
				this.ctx.undo();
				break;
			case 'redo':
				e.preventDefault();
				this.ctx.redo();
				break;
			case 'copy':
				if ((this.ctx.host.hasTextSelection ?? browserHasTextSelection)()) return;
				if (!this.state.hasSelection) return;
				e.preventDefault();
				this.ctx.doc.copySelection({
					selectedImageSet: this.state.selectedImageSet,
					selectedCaptureIds: this.state.selectedCaptureIds
				});
				break;
			case 'mode':
				if (command.mode !== 'capture' && this.state.draftCaptureRect !== null) {
					this.cancelDraftCapture(false);
				}
				this.state.mode = command.mode;
				break;
			case 'request-clear':
				e.preventDefault();
				this.ctx.host.requestClear();
				break;
			case 'delete-selected':
				if (!this.state.hasSelection) return;
				e.preventDefault();
				this.ctx.deleteSelectedCaptureGroups();
				break;
			case 'fit-all':
				e.preventDefault();
				this.fitAllContent();
				break;
			case 'reset-view':
				this.resetView();
				break;
			case 'zoom-in':
				e.preventDefault();
				this.zoomIn();
				break;
			case 'zoom-out':
				e.preventDefault();
				this.zoomOut();
				break;
			case 'toggle-sidebar':
				this.ctx.host.toggleSidebar();
				break;
		}
	};

	handleKeyUp = (e: KeyboardEvent): void => {
		this.state.ctrlPressed = e.ctrlKey || e.metaKey;
		if (e.code === 'Space') {
			this.state.spacePressed = false;
		}
	};

	handleWindowBlur = (): void => {
		this.state.ctrlPressed = false;
		this.state.spacePressed = false;
		this.state.movingCaptureId = null;
		this.state.linkingFromCaptureId = null;
	};
}
