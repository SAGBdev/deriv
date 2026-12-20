import { flushSync } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
import {
	computeBounds,
	fitCameraToRects,
	normalizeRect,
	placeTiledRect,
	pointNearStroke,
	rectsIntersect,
	screenToWorld,
	shrinkRectToStrokes,
	zoomAtPoint
} from '#lib/canvas/camera.ts';
import {
	compressCanvasForStorage,
	decodeImageBlobToCanvas,
	exportRegionToPng
} from '#lib/canvas/export.ts';
import { StrokeSmoother } from '#lib/canvas/smoother.ts';
import {
	deleteCanvasDatabase,
	loadCanvasState,
	saveCanvasSlices,
	type PersistedCanvasImage,
	type SaveCanvasSlicesInput,
	type StorageSlice
} from '#lib/canvas/storage.ts';
import type { Camera, CanvasMode, Point, Rect, Stroke } from '#lib/canvas/types.ts';
import { formatForLlm } from '#lib/ocr/latex.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import {
	composeChainOutput,
	computeCaptureChains,
	computeLinkCurve,
	distanceToLinkCurve,
	hasDirectLink,
	isPointWithinCurveBounds,
	wouldCreateCycle,
	type CaptureChain
} from './graph.ts';
import {
	buildCopiedCaptureBundle,
	collectCapturesForImages as collectCapturesForImagesPure,
	collectStrokesForGroups as collectStrokesForGroupsPure,
	materializePastedBundle
} from './clipboard.ts';
import {
	createHistorySnapshot as createSnapshotFromState,
	pruneSelectionToSnapshot,
	pushBoundedSnapshot
} from './history.ts';
import { isInteractiveControlTarget, isTypingTarget, resolveWorkspaceCommand } from './keyboard.ts';
import {
	hydratePersistedCapture as hydrateCaptureRecord,
	serializeCaptures,
	serializeImages,
	serializeLinks
} from './persistence-codec.ts';
import { renderWorkspaceCanvas } from './renderer.ts';
import type {
	CanvasImage,
	CaptureGroup,
	CaptureLink,
	ChainFormat,
	CopiedCaptureBundle,
	GroupDragState,
	HistorySnapshot,
	LinkDragState,
	ShrinkAnim
} from './types.ts';
import { PEN_SIZES } from './types.ts';

const STROKE_COLOR = '#171614';
const MIN_CAPTURE_SIZE = 8;
const CAPTURE_PADDING = 16;
const ERASER_SCREEN_RADIUS = 12;
const MIN_STROKE_SCREEN_SPACING = 1.5;

export interface CanvasControllerHost {
	recognizeWithModel: (
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	) => Promise<OcrResult>;
	getModelLabel: (override: OcrModelSelection | null) => string;
	getActiveModelSummary: () => string;
	getResolvedTheme: () => 'light' | 'dark';
	isSettingsOpen: () => boolean;
	closeSettings: () => void;
	isModalOpen: () => boolean;
	areSingleKeyShortcutsEnabled?: () => boolean;
	requestClear: () => void;
	toggleSidebar: () => void;
}

export class CanvasController {
	mode = $state<CanvasMode>('write');
	penWidth = $state<number>(PEN_SIZES[1].width);
	camera = $state<Camera>({ x: 0, y: 0, zoom: 1 });
	strokeCount = $state(0);
	undoCount = $state(0);
	redoCount = $state(0);
	spacePressed = $state(false);
	ctrlPressed = $state(false);
	isPanning = $state(false);
	images = $state<CanvasImage[]>([]);
	selectedImageIds = $state<string[]>([]);
	hoveredImageId = $state<string | null>(null);
	captureGroups = $state<CaptureGroup[]>([]);
	selectedCaptureIds = $state<string[]>([]);
	hoveredCaptureId = $state<string | null>(null);
	links = $state<CaptureLink[]>([]);
	selectedLinkId = $state<string | null>(null);
	hoveredLinkId = $state<string | null>(null);
	openChainId = $state<string | null>(null);
	zoomedChainId = $state<string | null>(null);
	chainFormat = $state<ChainFormat>('aligned');
	copiedChainId = $state<string | null>(null);
	transitioningCaptureId = $state<string | null>(null);
	movingCaptureId = $state<string | null>(null);
	linkingFromCaptureId = $state<string | null>(null);
	statusAnnouncement = $state<string>('');
	isDragOver = $state(false);
	viewportWidth = $state(0);
	viewportHeight = $state(0);

	private isDraggingGroup = $state(false);
	private cachedChains: CaptureChain[] = [];

	readonly effectiveMode = $derived<CanvasMode>(this.ctrlPressed ? 'select' : this.mode);
	readonly selectedImageSet = $derived(new SvelteSet(this.selectedImageIds));
	readonly selectedCaptureSet = $derived(new SvelteSet(this.selectedCaptureIds));
	readonly captureById = $derived(new SvelteMap(this.captureGroups.map((g) => [g.id, g])));
	readonly chains = $derived.by<CaptureChain[]>(() => {
		if (this.isDraggingGroup) {
			return this.cachedChains;
		}
		const next = computeCaptureChains(this.captureGroups, this.links);
		this.cachedChains = next;
		return next;
	});
	readonly hasSelection = $derived(
		this.selectedCaptureIds.length > 0 ||
			this.selectedImageIds.length > 0 ||
			this.selectedLinkId !== null
	);
	readonly hasHoverTarget = $derived(
		this.hoveredCaptureId !== null || this.hoveredImageId !== null || this.hoveredLinkId !== null
	);
	readonly zoomPercent = $derived(Math.round(this.camera.zoom * 100));
	readonly hasContent = $derived(
		this.strokeCount > 0 || this.captureGroups.length > 0 || this.images.length > 0
	);

	// Non-reactive mutable geometry state for high-frequency pointer drawing
	private canvasEl: HTMLCanvasElement | null = null;
	private cachedCanvasRect: DOMRect | null = null;
	private disposed = false;
	private clearGeneration = 0;
	private baseSceneVersion = 0;
	private strokes: Stroke[] = [];
	private undoStack: HistorySnapshot[] = [];
	private redoStack: HistorySnapshot[] = [];
	private activeStroke: Stroke | null = null;
	private strokeSmoother: StrokeSmoother | null = null;
	private isErasing = false;
	private eraseSnapshotTaken = false;
	private selectionStart: { x: number; y: number } | null = null;
	private selectionRect: Rect | null = null;
	private hiddenCaptureIds: string[] = [];
	private shrinkAnims: Record<string, ShrinkAnim | undefined> = {};
	private captureAbortControllers: Record<string, AbortController | undefined> = {};
	private activePointerId: number | null = null;
	private panLastScreen: { x: number; y: number } | null = null;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private dirtySlices: Partial<Record<StorageSlice, true>> = {};
	private dirtyStrokeIds: Record<string, true> = {};
	private deletedStrokeIds: Record<string, true> = {};
	private fullStrokeSync = false;
	private dirtyImageIds: Record<string, true> = {};
	private deletedImageIds: Record<string, true> = {};
	private fullImageSync = false;
	private dpr = 1;
	private rafPending = false;
	private draggingGroup: GroupDragState | null = null;
	private linkDrag: LinkDragState | null = null;
	private lastHandleDragMoved = false;
	private lastLinkDragStart: { x: number; y: number } | null = null;
	private lastLinkDragMoved = false;
	private announcementTimer: ReturnType<typeof setTimeout> | null = null;
	private copiedCaptures: CopiedCaptureBundle | null = null;
	private readonly host: CanvasControllerHost;

	constructor(host: CanvasControllerHost) {
		this.host = host;
	}

	announce = (message: string): void => {
		this.statusAnnouncement = message;
		announcePolite(message);
		if (this.announcementTimer !== null) {
			clearTimeout(this.announcementTimer);
		}
		this.announcementTimer = setTimeout(() => {
			if (this.statusAnnouncement === message) {
				this.statusAnnouncement = '';
			}
		}, 3000);
	};

	toggleMoveMode = (id: string): void => {
		if (this.movingCaptureId === id) {
			this.exitMoveMode();
			return;
		}
		if (!this.captureGroups.some((g) => g.id === id)) return;
		this.linkingFromCaptureId = null;
		this.selectCapture(id);
		this.movingCaptureId = id;
		this.announce(
			'Move mode active. Use arrow keys or directional buttons to move capture. Press Enter or Escape to finish.'
		);
	};

	exitMoveMode = (announceExit = true): void => {
		if (this.movingCaptureId === null) return;
		this.movingCaptureId = null;
		if (announceExit) {
			this.announce('Exited move mode.');
		}
	};

	nudgeCapture = (id: string, dx: number, dy: number): void => {
		const group = this.captureGroups.find((g) => g.id === id);
		if (!group) return;
		const worldDx = dx / this.camera.zoom;
		const worldDy = dy / this.camera.zoom;
		if (worldDx === 0 && worldDy === 0) return;

		this.pushUndoSnapshot();
		const movingStrokes = this.collectStrokesForGroups([group]);
		group.rect = {
			x: group.rect.x + worldDx,
			y: group.rect.y + worldDy,
			width: group.rect.width,
			height: group.rect.height
		};
		for (const stroke of movingStrokes) {
			stroke.points = stroke.points.map((p) => ({
				x: p.x + worldDx,
				y: p.y + worldDy,
				pressure: p.pressure
			}));
			stroke.bounds = {
				x: stroke.bounds.x + worldDx,
				y: stroke.bounds.y + worldDy,
				width: stroke.bounds.width,
				height: stroke.bounds.height
			};
		}
		if (movingStrokes.length > 0) {
			this.markStrokesDirty(movingStrokes.map((s) => s.id));
		}
		this.scheduleRender();
		if (movingStrokes.length > 0) {
			this.schedulePersist('captures', 'strokes');
		} else {
			this.schedulePersist('captures');
		}
	};

	toggleLinkPicker = (fromId: string): void => {
		if (this.linkingFromCaptureId === fromId) {
			this.cancelLinkPicker();
			return;
		}
		if (!this.captureGroups.some((g) => g.id === fromId)) return;
		this.movingCaptureId = null;
		this.selectCapture(fromId);
		this.linkingFromCaptureId = fromId;
		const targets = this.getEligibleLinkTargets(fromId);
		this.announce(
			targets.length > 0
				? `Link mode active. ${targets.length} target ${targets.length === 1 ? 'capture' : 'captures'} available. Choose a target or click a capture on the canvas.`
				: 'Link mode active. No other eligible captures available to link.'
		);
	};

	cancelLinkPicker = (announceCancel = true): void => {
		if (this.linkingFromCaptureId === null) return;
		this.linkingFromCaptureId = null;
		if (announceCancel) {
			this.announce('Cancelled link selection.');
		}
	};

	getEligibleLinkTargets = (fromId: string): CaptureGroup[] => {
		return this.captureGroups.filter((g) => this.canCreateLink(fromId, g.id));
	};

	completeLinkSelection = (toId: string): boolean => {
		const fromId = this.linkingFromCaptureId;
		if (!fromId) return false;
		const created = this.createLink(fromId, toId);
		this.linkingFromCaptureId = null;
		if (created) {
			this.announce('Linked captures into a derivation chain.');
		}
		return created;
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

	setMode = (nextMode: CanvasMode): void => {
		this.mode = nextMode;
	};

	setPenWidth = (width: number): void => {
		this.penWidth = width;
		this.mode = 'write';
	};

	selectCapture = (id: string): void => {
		if (!this.selectedCaptureSet.has(id)) {
			this.selectedCaptureIds = [id];
		}
		this.selectedImageIds = [];
		this.selectedLinkId = null;
		this.scheduleRender();
	};

	updateCaptureLatex = (id: string, latex: string): void => {
		const group = this.captureById.get(id);
		if (group) {
			group.latex = latex;
			this.schedulePersist('captures');
		}
	};

	updateCaptureComment = (id: string, comment: string): void => {
		const group = this.captureById.get(id);
		if (group) {
			group.comment = comment;
			this.schedulePersist('captures');
		}
	};

	canCreateLink(fromId: string, toId: string): boolean {
		if (fromId === toId) return false;
		if (hasDirectLink(this.links, fromId, toId)) return false;
		return !wouldCreateCycle(this.links, fromId, toId);
	}

	createLink = (fromId: string, toId: string, label = ''): boolean => {
		if (!this.canCreateLink(fromId, toId)) return false;
		this.pushUndoSnapshot();
		this.links.push({
			id: crypto.randomUUID(),
			fromId,
			toId,
			label
		});
		const nextChains = computeCaptureChains(this.captureGroups, this.links);
		const joinedChain = nextChains.find(
			(chain) => chain.nodeIndexById.has(fromId) && chain.nodeIndexById.has(toId)
		);
		if (joinedChain) {
			this.openChainId = joinedChain.id;
		}
		this.selectedLinkId = null;
		this.scheduleRender();
		this.schedulePersist('links');
		return true;
	};

	deleteLink = (linkId: string): void => {
		if (!this.links.some((l) => l.id === linkId)) return;
		this.pushUndoSnapshot();
		this.links = this.links.filter((l) => l.id !== linkId);
		if (this.selectedLinkId === linkId) {
			this.selectedLinkId = null;
		}
		this.syncOpenChainState();
		this.scheduleRender();
		this.schedulePersist('links');
	};

	unlinkCapture = (captureId: string): void => {
		if (!this.links.some((l) => l.fromId === captureId || l.toId === captureId)) return;
		this.pushUndoSnapshot();
		this.links = this.links.filter((l) => l.fromId !== captureId && l.toId !== captureId);
		if (this.selectedLinkId && !this.links.some((l) => l.id === this.selectedLinkId)) {
			this.selectedLinkId = null;
		}
		this.syncOpenChainState();
		this.scheduleRender();
		this.schedulePersist('links');
	};

	private syncOpenChainState(): void {
		const validIds: Record<string, true> = {};
		for (const c of this.chains) {
			validIds[c.id] = true;
		}
		if (this.openChainId && !validIds[this.openChainId]) {
			this.openChainId = null;
		}
		if (this.zoomedChainId && !validIds[this.zoomedChainId]) {
			this.zoomedChainId = null;
		}
	}

	toggleChainPopover = (chainId: string): void => {
		if (this.openChainId === chainId) {
			this.openChainId = null;
			if (this.zoomedChainId === chainId) {
				this.zoomedChainId = null;
			}
		} else {
			this.openChainId = chainId;
		}
	};

	closeChainPopover = (): void => {
		this.openChainId = null;
		this.zoomedChainId = null;
	};

	toggleChainZoom = (chainId: string): void => {
		if (this.zoomedChainId === chainId) {
			this.zoomedChainId = null;
		} else {
			this.openChainId = chainId;
			this.zoomedChainId = chainId;
		}
	};

	setChainFormat = (format: ChainFormat): void => {
		this.chainFormat = format;
	};

	copyChainOutput = async (chain: CaptureChain): Promise<void> => {
		const nodes = chain.orderedIds
			.map((id) => this.captureGroups.find((g) => g.id === id))
			.filter((g): g is CaptureGroup => Boolean(g))
			.map((g) => ({ latex: g.latex, comment: g.comment }));
		const output = composeChainOutput(nodes, this.chainFormat);
		if (!output.trim()) return;
		await navigator.clipboard.writeText(output);
		announcePolite('Copied joined group output to clipboard.');
		this.copiedChainId = chain.id;
		setTimeout(() => {
			if (this.copiedChainId === chain.id) {
				this.copiedChainId = null;
			}
		}, 1500);
	};

	scheduleRender = (): void => {
		if (this.rafPending) return;
		this.rafPending = true;
		requestAnimationFrame(() => {
			this.rafPending = false;
			this.render();
		});
	};

	private render(): void {
		if (!this.canvasEl) return;
		const ctx = this.canvasEl.getContext('2d');
		if (!ctx) return;

		const needsAnotherFrame = renderWorkspaceCanvas(ctx, this.canvasEl, {
			camera: this.camera,
			dpr: this.dpr,
			viewportWidth: this.viewportWidth,
			viewportHeight: this.viewportHeight,
			resolvedTheme: this.host.getResolvedTheme(),
			strokes: this.strokes,
			activeStroke: this.activeStroke,
			images: this.images,
			selectedImageSet: this.selectedImageSet,
			hoveredImageId: this.hoveredImageId,
			captureGroups: this.captureGroups,
			selectedCaptureSet: this.selectedCaptureSet,
			hoveredCaptureId: this.hoveredCaptureId,
			links: this.links,
			chains: this.chains,
			selectedLinkId: this.selectedLinkId,
			hoveredLinkId: this.hoveredLinkId,
			linkDrag: this.linkDrag,
			shrinkAnims: this.shrinkAnims,
			selectionRect: this.selectionRect,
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
					: null,
			baseSceneVersion: this.baseSceneVersion
		});

		if (needsAnotherFrame) {
			this.scheduleRender();
		}
	}

	private invalidateCanvasRect = (): void => {
		this.cachedCanvasRect = null;
	};

	private refreshCanvasRect(): void {
		this.cachedCanvasRect = this.canvasEl ? this.canvasEl.getBoundingClientRect() : null;
	}

	private getCanvasRect(): DOMRect {
		if (!this.cachedCanvasRect) {
			this.cachedCanvasRect = this.canvasEl!.getBoundingClientRect();
		}
		return this.cachedCanvasRect;
	}

	private resizeCanvas(): void {
		if (!this.canvasEl) return;
		const rect = this.canvasEl.getBoundingClientRect();
		this.cachedCanvasRect = rect;
		this.viewportWidth = rect.width;
		this.viewportHeight = rect.height;
		this.dpr = window.devicePixelRatio || 1;
		this.canvasEl.width = Math.max(1, Math.floor(rect.width * this.dpr));
		this.canvasEl.height = Math.max(1, Math.floor(rect.height * this.dpr));
		this.scheduleRender();
	}

	attachCanvas = (node: HTMLCanvasElement): (() => void) => {
		this.canvasEl = node;
		this.resizeCanvas();
		const observer = new ResizeObserver(() => this.resizeCanvas());
		observer.observe(node);
		window.addEventListener('scroll', this.invalidateCanvasRect, { capture: true, passive: true });
		window.addEventListener('resize', this.invalidateCanvasRect, { capture: true, passive: true });

		let cancelled = false;
		void loadCanvasState().then(async (saved) => {
			if (cancelled || !saved) return;
			const hasSavedContent =
				saved.strokes.length > 0 || saved.captures.length > 0 || saved.images.length > 0;
			if (!hasSavedContent) return;
			if (this.strokes.length > 0 || this.captureGroups.length > 0 || this.images.length > 0) {
				return;
			}

			const restoredImages = (
				await Promise.all(saved.images.map((item) => this.hydratePersistedImage(item)))
			).filter((item): item is CanvasImage => item !== null);
			const restoredCaptures = saved.captures.map((item) => this.hydratePersistedCapture(item));
			if (
				cancelled ||
				this.strokes.length > 0 ||
				this.captureGroups.length > 0 ||
				this.images.length > 0
			) {
				return;
			}

			this.strokes = saved.strokes;
			this.strokeCount = this.strokes.length;
			this.camera = saved.camera;
			this.images = restoredImages;
			this.baseSceneVersion += 1;
			this.captureGroups = restoredCaptures;
			this.links = saved.links.map((l) => ({ ...l }));
			this.scheduleRender();
		});

		return () => {
			cancelled = true;
			if (this.saveTimer !== null) {
				clearTimeout(this.saveTimer);
				this.saveTimer = null;
			}
			observer.disconnect();
			window.removeEventListener('scroll', this.invalidateCanvasRect, { capture: true });
			window.removeEventListener('resize', this.invalidateCanvasRect, { capture: true });
			if (this.canvasEl === node) {
				this.canvasEl = null;
				this.cachedCanvasRect = null;
			}
		};
	};

	private createHistorySnapshot(): HistorySnapshot {
		return createSnapshotFromState({
			strokes: this.strokes,
			images: this.images,
			captureGroups: this.captureGroups,
			links: this.links
		});
	}

	private pushUndoSnapshot(): void {
		pushBoundedSnapshot(this.undoStack, this.createHistorySnapshot());
		this.redoStack = [];
		this.undoCount = this.undoStack.length;
		this.redoCount = 0;
	}

	private async hydratePersistedImage(item: PersistedCanvasImage): Promise<CanvasImage | null> {
		try {
			const canvas = await decodeImageBlobToCanvas(item.blob);
			return {
				id: item.id,
				rect: { ...item.rect },
				canvas,
				persistedBlob: item.blob
			};
		} catch {
			return null;
		}
	}

	private hydratePersistedCapture(item: Parameters<typeof hydrateCaptureRecord>[0]): CaptureGroup {
		return hydrateCaptureRecord(item);
	}

	private buildPersistedCaptures() {
		return serializeCaptures(this.captureGroups);
	}

	private buildPersistedLinks() {
		return serializeLinks(this.links);
	}

	private buildPersistedImages() {
		return serializeImages(this.images);
	}

	private markStrokesDirty(ids: Iterable<string>): void {
		for (const id of ids) {
			this.dirtyStrokeIds[id] = true;
			delete this.deletedStrokeIds[id];
		}
	}

	private markStrokesDeleted(ids: Iterable<string>): void {
		for (const id of ids) {
			this.deletedStrokeIds[id] = true;
			delete this.dirtyStrokeIds[id];
		}
	}

	private markImagesDirty(ids: Iterable<string>): void {
		for (const id of ids) {
			this.dirtyImageIds[id] = true;
			delete this.deletedImageIds[id];
		}
	}

	private markImagesDeleted(ids: Iterable<string>): void {
		for (const id of ids) {
			this.deletedImageIds[id] = true;
			delete this.dirtyImageIds[id];
		}
	}

	private clearDirtyEntityTracking(): void {
		this.dirtyStrokeIds = {};
		this.deletedStrokeIds = {};
		this.fullStrokeSync = false;
		this.dirtyImageIds = {};
		this.deletedImageIds = {};
		this.fullImageSync = false;
	}

	private schedulePersist(...slices: StorageSlice[]): void {
		if (slices.length === 0) {
			this.dirtySlices.camera = true;
			this.dirtySlices.strokes = true;
			this.dirtySlices.captures = true;
			this.dirtySlices.links = true;
			this.dirtySlices.images = true;
			this.fullStrokeSync = true;
			this.fullImageSync = true;
		} else {
			for (const slice of slices) {
				this.dirtySlices[slice] = true;
			}
		}
		if (this.saveTimer !== null) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			this.saveTimer = null;
			const toSave = Object.keys(this.dirtySlices) as StorageSlice[];
			this.dirtySlices = {};
			const payload: SaveCanvasSlicesInput = {};
			for (const slice of toSave) {
				switch (slice) {
					case 'camera':
						payload.camera = this.camera;
						break;
					case 'strokes':
						if (this.fullStrokeSync) {
							payload.strokes = this.strokes;
						} else {
							const putStrokes: Stroke[] = [];
							for (const stroke of this.strokes) {
								if (this.dirtyStrokeIds[stroke.id]) {
									putStrokes.push(stroke);
								}
							}
							payload.strokeDelta = {
								put: putStrokes,
								deleteIds: Object.keys(this.deletedStrokeIds),
								order: this.strokes.map((s) => s.id)
							};
						}
						this.dirtyStrokeIds = {};
						this.deletedStrokeIds = {};
						this.fullStrokeSync = false;
						break;
					case 'captures':
						payload.captures = this.buildPersistedCaptures();
						break;
					case 'links':
						payload.links = this.buildPersistedLinks();
						break;
					case 'images':
						if (this.fullImageSync) {
							payload.images = this.buildPersistedImages();
						} else {
							const dirtyImages: CanvasImage[] = [];
							const order: string[] = [];
							const sizesById: Record<string, number> = {};
							for (const img of this.images) {
								if (img.persistedBlob && img.persistedBlob.size > 0) {
									order.push(img.id);
									sizesById[img.id] = img.persistedBlob.size;
									if (this.dirtyImageIds[img.id]) {
										dirtyImages.push(img);
									}
								}
							}
							payload.imageDelta = {
								put: serializeImages(dirtyImages),
								deleteIds: Object.keys(this.deletedImageIds),
								order,
								sizesById
							};
						}
						this.dirtyImageIds = {};
						this.deletedImageIds = {};
						this.fullImageSync = false;
						break;
				}
			}
			void saveCanvasSlices(payload);
		}, 350);
	}

	private eraseAt(wx: number, wy: number): void {
		const worldRadius = ERASER_SCREEN_RADIUS / this.camera.zoom;
		const remaining: Stroke[] = [];
		const erasedIds: string[] = [];
		for (const s of this.strokes) {
			if (pointNearStroke(wx, wy, s, worldRadius)) {
				erasedIds.push(s.id);
			} else {
				remaining.push(s);
			}
		}
		if (erasedIds.length === 0) return;

		if (!this.eraseSnapshotTaken) {
			this.pushUndoSnapshot();
			this.eraseSnapshotTaken = true;
		}
		this.strokes = remaining;
		this.strokeCount = this.strokes.length;
		this.baseSceneVersion += 1;
		this.markStrokesDeleted(erasedIds);
		this.scheduleRender();
		this.schedulePersist('strokes');
	}

	private getCanvasPoint(e: MouseEvent): { sx: number; sy: number; wx: number; wy: number } {
		const rect = this.getCanvasRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const world = screenToWorld(sx, sy, this.camera);
		return { sx, sy, wx: world.x, wy: world.y };
	}

	private getPressure(e: PointerEvent): number {
		if (e.pointerType === 'pen' && e.pressure > 0) {
			return e.pressure;
		}
		return 0.5;
	}

	private async runCaptureGroup(group: CaptureGroup): Promise<void> {
		const controller = new AbortController();
		this.captureAbortControllers[group.id] = controller;

		try {
			const region = await exportRegionToPng(
				this.strokes,
				group.rect,
				{
					padding: 0,
					scale: 2,
					background: '#ffffff'
				},
				this.images
			);
			if (controller.signal.aborted) return;

			const result = await this.host.recognizeWithModel(region, group.modelOverride, {
				signal: controller.signal,
				onProgress: (progress) => {
					if (!controller.signal.aborted) {
						group.ocrProgress = progress;
					}
				}
			});
			if (controller.signal.aborted) return;

			group.latex = result.latex;
			group.ocrNote = result.note ?? null;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			group.ocrError = err instanceof Error ? err.message : 'OCR failed.';
		} finally {
			if (this.captureAbortControllers[group.id] === controller) {
				delete this.captureAbortControllers[group.id];
			}
			if (!controller.signal.aborted) {
				group.isRecognizing = false;
				group.ocrProgress = null;
				if (this.captureGroups.some((g) => g.id === group.id)) {
					group.open = true;
					this.scheduleRender();
					this.schedulePersist('captures');
				}
			}
		}
	}

	toggleCapturePopover = (id: string): void => {
		const group = this.captureGroups.find((g) => g.id === id);
		if (!group) return;
		this.hiddenCaptureIds = [];
		group.open = !group.open;
		if (!group.open) group.zoomed = false;
		this.scheduleRender();
	};

	toggleCaptureZoom = (id: string): void => {
		const group = this.captureGroups.find((g) => g.id === id);
		if (!group) return;

		const apply = () => {
			const nextZoomed = !group.zoomed;
			for (const g of this.captureGroups) {
				g.zoomed = false;
			}
			group.zoomed = nextZoomed;
			if (nextZoomed) {
				group.open = true;
			}
			this.scheduleRender();
		};

		const prefersReducedMotion =
			typeof window !== 'undefined' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches;

		if (
			!prefersReducedMotion &&
			typeof document !== 'undefined' &&
			typeof document.startViewTransition === 'function'
		) {
			flushSync(() => {
				this.transitioningCaptureId = id;
			});
			const transition = document.startViewTransition(() => {
				flushSync(apply);
			});
			void transition.finished.finally(() => {
				if (this.transitioningCaptureId === id) {
					this.transitioningCaptureId = null;
				}
			});
		} else {
			apply();
		}
	};

	rerunCaptureGroup = (group: CaptureGroup): void => {
		this.captureAbortControllers[group.id]?.abort();
		delete this.captureAbortControllers[group.id];
		group.isRecognizing = true;
		group.ocrError = null;
		group.ocrNote = null;
		group.ocrProgress = null;
		group.modelLabel = this.host.getModelLabel(group.modelOverride);
		void this.runCaptureGroup(group);
	};

	setCaptureModelOverride = (group: CaptureGroup, override: OcrModelSelection | null): void => {
		group.modelOverride = override;
		this.schedulePersist('captures');
		this.rerunCaptureGroup(group);
	};

	deleteSelectedCaptureGroups = (): void => {
		if (!this.hasSelection) return;
		if (
			this.selectedLinkId &&
			this.selectedCaptureIds.length === 0 &&
			this.selectedImageIds.length === 0
		) {
			this.deleteLink(this.selectedLinkId);
			return;
		}
		const selectedImages = this.images.filter((img) => this.selectedImageSet.has(img.id));
		const attachedCaptures = this.collectCapturesForImages(selectedImages);
		const deleteCaptureIds: Record<string, true> = {};
		for (const id of this.selectedCaptureIds) {
			deleteCaptureIds[id] = true;
		}
		for (const g of attachedCaptures) {
			deleteCaptureIds[g.id] = true;
		}
		const selectedCaptures = this.captureGroups.filter((g) => deleteCaptureIds[g.id]);
		if (selectedCaptures.length === 0 && selectedImages.length === 0 && !this.selectedLinkId) {
			return;
		}

		this.pushUndoSnapshot();
		const removeStrokes = this.collectStrokesForGroups(selectedCaptures);
		if (removeStrokes.length > 0) {
			const removeStrokeIds: Record<string, true> = {};
			for (const s of removeStrokes) {
				removeStrokeIds[s.id] = true;
			}
			this.strokes = this.strokes.filter((s) => !removeStrokeIds[s.id]);
			this.strokeCount = this.strokes.length;
		}
		for (const g of selectedCaptures) {
			this.captureAbortControllers[g.id]?.abort();
			delete this.captureAbortControllers[g.id];
			delete this.shrinkAnims[g.id];
		}
		const prevLinkCount = this.links.length;
		this.captureGroups = this.captureGroups.filter((g) => !deleteCaptureIds[g.id]);
		this.links = this.links.filter(
			(l) =>
				l.id !== this.selectedLinkId && !deleteCaptureIds[l.fromId] && !deleteCaptureIds[l.toId]
		);
		this.images = this.images.filter((img) => !this.selectedImageSet.has(img.id));
		if (removeStrokes.length > 0 || selectedImages.length > 0) {
			this.baseSceneVersion += 1;
		}
		this.selectedCaptureIds = [];
		this.selectedImageIds = [];
		this.selectedLinkId = null;
		if (this.movingCaptureId && deleteCaptureIds[this.movingCaptureId]) {
			this.movingCaptureId = null;
		}
		if (this.linkingFromCaptureId && deleteCaptureIds[this.linkingFromCaptureId]) {
			this.linkingFromCaptureId = null;
		}
		this.syncOpenChainState();
		this.scheduleRender();
		const dirty: StorageSlice[] = [];
		if (removeStrokes.length > 0) {
			this.markStrokesDeleted(removeStrokes.map((s) => s.id));
			dirty.push('strokes');
		}
		if (selectedCaptures.length > 0) dirty.push('captures');
		if (selectedImages.length > 0) {
			this.markImagesDeleted(selectedImages.map((img) => img.id));
			dirty.push('images');
		}
		if (this.links.length !== prevLinkCount) dirty.push('links');
		if (dirty.length > 0) this.schedulePersist(...dirty);
	};

	deleteCaptureGroup = (id: string): void => {
		this.captureAbortControllers[id]?.abort();
		delete this.captureAbortControllers[id];
		delete this.shrinkAnims[id];
		const prevLinkCount = this.links.length;
		this.selectedCaptureIds = this.selectedCaptureIds.filter((selectedId) => selectedId !== id);
		if (this.movingCaptureId === id) {
			this.movingCaptureId = null;
		}
		if (this.linkingFromCaptureId === id) {
			this.linkingFromCaptureId = null;
		}
		this.captureGroups = this.captureGroups.filter((g) => g.id !== id);
		this.links = this.links.filter((l) => l.fromId !== id && l.toId !== id);
		if (this.selectedLinkId && !this.links.some((l) => l.id === this.selectedLinkId)) {
			this.selectedLinkId = null;
		}
		this.syncOpenChainState();
		this.scheduleRender();
		if (this.links.length !== prevLinkCount) {
			this.schedulePersist('captures', 'links');
		} else {
			this.schedulePersist('captures');
		}
	};

	private collectCapturesForImages(images: readonly CanvasImage[]): CaptureGroup[] {
		return collectCapturesForImagesPure(images, this.captureGroups);
	}

	private collectStrokesForGroups(groups: readonly CaptureGroup[]): Stroke[] {
		return collectStrokesForGroupsPure(groups, this.strokes);
	}

	private copySelectedCaptureGroups(): void {
		const bundle = buildCopiedCaptureBundle({
			images: this.images,
			selectedImageIds: this.selectedImageSet,
			captureGroups: this.captureGroups,
			selectedCaptureIds: this.selectedCaptureIds,
			strokes: this.strokes,
			links: this.links
		});
		if (bundle) {
			this.copiedCaptures = bundle;
		}
	}

	private pasteCopiedCaptures(): void {
		if (
			!this.copiedCaptures ||
			(this.copiedCaptures.items.length === 0 && this.copiedCaptures.images.length === 0)
		) {
			return;
		}
		const stageWidth = this.canvasEl?.clientWidth || window.innerWidth;
		const stageHeight = this.canvasEl?.clientHeight || window.innerHeight;
		const anchor = screenToWorld(stageWidth / 2, stageHeight / 2, this.camera);
		const viewportOrigin = screenToWorld(0, 0, this.camera);
		const viewportBounds: Rect = {
			x: viewportOrigin.x,
			y: viewportOrigin.y,
			width: stageWidth / this.camera.zoom,
			height: stageHeight / this.camera.zoom
		};
		const occupiedRects = [
			...this.images.map((img) => img.rect),
			...this.captureGroups.map((g) => g.rect)
		];
		const targetBundleRect = placeTiledRect(
			anchor,
			this.copiedCaptures.bounds.width,
			this.copiedCaptures.bounds.height,
			occupiedRects,
			viewportBounds,
			24 / this.camera.zoom
		);

		this.pushUndoSnapshot();
		const pasted = materializePastedBundle(this.copiedCaptures, targetBundleRect);

		if (pasted.strokes.length > 0) {
			this.strokes.push(...pasted.strokes);
			this.strokeCount = this.strokes.length;
		}
		this.images.push(...pasted.images);
		if (pasted.images.length > 0) {
			this.baseSceneVersion += 1;
		}
		this.captureGroups.push(...pasted.captureGroups);
		this.links.push(...pasted.links);
		this.selectedImageIds = pasted.images.map((img) => img.id);
		this.selectedCaptureIds = pasted.captureGroups.map((g) => g.id);
		this.selectedLinkId = null;
		this.scheduleRender();
		const dirty: StorageSlice[] = [];
		if (pasted.strokes.length > 0) {
			this.markStrokesDirty(pasted.strokes.map((s) => s.id));
			dirty.push('strokes');
		}
		if (pasted.images.length > 0) {
			this.markImagesDirty(pasted.images.map((img) => img.id));
			dirty.push('images');
		}
		if (pasted.captureGroups.length > 0) dirty.push('captures');
		if (pasted.links.length > 0) dirty.push('links');
		if (dirty.length > 0) this.schedulePersist(...dirty);
	}

	private reconcileImagePersistedBlob(imageId: string, blob: Blob): void {
		let foundInLive = false;
		for (const img of this.images) {
			if (img.id === imageId) {
				img.persistedBlob = blob;
				foundInLive = true;
			}
		}
		for (const snap of this.undoStack) {
			for (const img of snap.images) {
				if (img.id === imageId) {
					img.persistedBlob = blob;
				}
			}
		}
		for (const snap of this.redoStack) {
			for (const img of snap.images) {
				if (img.id === imageId) {
					img.persistedBlob = blob;
				}
			}
		}
		if (this.copiedCaptures) {
			for (const item of this.copiedCaptures.images) {
				if (item.sourceId === imageId) {
					item.persistedBlob = blob;
				}
			}
		}
		if (foundInLive) {
			this.markImagesDirty([imageId]);
			this.schedulePersist('images');
		}
	}

	private placeCanvasImage(
		canvas: HTMLCanvasElement,
		sourceBlob?: Blob,
		anchorWorld?: { x: number; y: number }
	): void {
		const stageWidth = this.canvasEl?.clientWidth || window.innerWidth;
		const stageHeight = this.canvasEl?.clientHeight || window.innerHeight;
		const maxWorldW = (stageWidth * 0.65) / this.camera.zoom;
		const maxWorldH = (stageHeight * 0.55) / this.camera.zoom;
		const scale = Math.min(1, maxWorldW / canvas.width, maxWorldH / canvas.height);
		const worldW = Math.max(MIN_CAPTURE_SIZE, canvas.width * scale);
		const worldH = Math.max(MIN_CAPTURE_SIZE, canvas.height * scale);
		const anchor = anchorWorld ?? screenToWorld(stageWidth / 2, stageHeight / 2, this.camera);
		const viewportOrigin = screenToWorld(0, 0, this.camera);
		const viewportBounds: Rect = {
			x: viewportOrigin.x,
			y: viewportOrigin.y,
			width: stageWidth / this.camera.zoom,
			height: stageHeight / this.camera.zoom
		};
		const occupiedRects = [
			...this.images.map((img) => img.rect),
			...this.captureGroups.map((g) => g.rect)
		];
		const rect = placeTiledRect(
			anchor,
			worldW,
			worldH,
			occupiedRects,
			viewportBounds,
			24 / this.camera.zoom
		);

		this.pushUndoSnapshot();
		const image: CanvasImage = {
			id: crypto.randomUUID(),
			rect,
			canvas,
			persistedBlob: sourceBlob
		};
		this.images.push(image);
		this.baseSceneVersion += 1;
		this.selectedImageIds = [image.id];
		this.selectedCaptureIds = [];
		this.scheduleRender();

		const imageId = image.id;
		const generation = this.clearGeneration;
		void compressCanvasForStorage(canvas)
			.then((compressedBlob) => {
				if (this.disposed || this.clearGeneration !== generation) return;
				this.reconcileImagePersistedBlob(imageId, compressedBlob);
			})
			.catch(() => {
				if (this.disposed || this.clearGeneration !== generation) return;
				if (sourceBlob) {
					this.reconcileImagePersistedBlob(imageId, sourceBlob);
				}
			});
	}

	private async addCanvasImage(
		sourceBlob: Blob,
		anchorWorld?: { x: number; y: number }
	): Promise<void> {
		const canvas = await decodeImageBlobToCanvas(sourceBlob);
		this.placeCanvasImage(canvas, sourceBlob, anchorWorld);
	}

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
			void this.addCanvasImage(file);
			return;
		}
		if (this.copiedCaptures) {
			e.preventDefault();
			this.pasteCopiedCaptures();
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
		this.isDragOver = true;
	};

	handleDragLeave = (e: DragEvent): void => {
		const currentTarget = e.currentTarget;
		if (
			currentTarget instanceof HTMLElement &&
			e.relatedTarget instanceof Node &&
			currentTarget.contains(e.relatedTarget)
		) {
			return;
		}
		this.isDragOver = false;
	};

	handleDrop = (e: DragEvent): void => {
		this.isDragOver = false;
		const file = this.extractImageFile(e.dataTransfer);
		if (!file) return;
		e.preventDefault();
		const canvasRect = this.canvasEl?.getBoundingClientRect();
		const dropWorld = canvasRect
			? screenToWorld(e.clientX - canvasRect.left, e.clientY - canvasRect.top, this.camera)
			: undefined;
		void this.addCanvasImage(file, dropWorld);
	};

	importImageBlob = async (sourceBlob: Blob): Promise<void> => {
		await this.addCanvasImage(sourceBlob);
	};

	importImageCanvas = (canvas: HTMLCanvasElement): void => {
		this.placeCanvasImage(canvas);
	};

	openScreenshotPicker = (): void => {
		const input = document.createElement('input');
		input.type = 'file';
		input.accept = 'image/*';
		input.onchange = () => {
			const file = input.files?.[0];
			if (file && file.type.startsWith('image/')) {
				void this.addCanvasImage(file);
			}
		};
		input.click();
	};

	private findCaptureGroupAt(wx: number, wy: number): CaptureGroup | undefined {
		for (let i = this.captureGroups.length - 1; i >= 0; i--) {
			const g = this.captureGroups[i];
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

	private findImageAt(wx: number, wy: number): CanvasImage | undefined {
		for (let i = this.images.length - 1; i >= 0; i--) {
			const img = this.images[i];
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
		for (const g of this.collectCapturesForImages(images)) {
			if (!seenCaptureIds[g.id]) {
				seenCaptureIds[g.id] = true;
				movingGroups.push(g);
			}
		}

		const origStrokes = this.collectStrokesForGroups(movingGroups).map((s) => ({
			stroke: s,
			origPoints: s.points.map((p) => ({ ...p })),
			origBounds: { ...s.bounds }
		}));
		const draggedStrokeIds = new SvelteSet(origStrokes.map((item) => item.stroke.id));
		this.cachedChains = this.chains;
		this.isDraggingGroup = true;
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
		if (!state.moved && Math.hypot(dx, dy) > 2 / this.camera.zoom) {
			state.moved = true;
		}
		if (
			state.moved &&
			!state.undoTaken &&
			(state.origStrokes.length > 0 || state.imageItems.length > 0)
		) {
			this.pushUndoSnapshot();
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
			this.baseSceneVersion += 1;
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
		this.scheduleRender();
	}

	private finishGroupDragState(state: GroupDragState): void {
		this.isDraggingGroup = false;
		this.draggingGroup = null;
		if (!state.moved && state.toggleOnClick) {
			const { kind, id: removeId } = state.toggleOnClick;
			if (kind === 'capture') {
				this.selectedCaptureIds = this.selectedCaptureIds.filter((id) => id !== removeId);
			} else {
				this.selectedImageIds = this.selectedImageIds.filter((id) => id !== removeId);
			}
			this.scheduleRender();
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
				for (let i = 0; i < this.strokes.length; i++) {
					const replacement = replacements[this.strokes[i].id];
					if (replacement) {
						this.strokes[i] = replacement;
					}
				}
				this.baseSceneVersion += 1;
			}
			if (state.imageItems.length > 0) {
				this.baseSceneVersion += 1;
			}
			const dirty: StorageSlice[] = [];
			if (state.items.length > 0) dirty.push('captures');
			if (state.imageItems.length > 0) {
				this.markImagesDirty(state.imageItems.map((item) => item.image.id));
				dirty.push('images');
			}
			if (state.origStrokes.length > 0) {
				this.markStrokesDirty(state.origStrokes.map((item) => item.stroke.id));
				dirty.push('strokes');
			}
			if (dirty.length > 0) this.schedulePersist(...dirty);
			this.scheduleRender();
		}
	}

	private cancelGroupDragState(state: GroupDragState): void {
		for (const item of state.imageItems) {
			item.image.rect = { ...item.origRect };
		}
		if (state.imageItems.length > 0 || state.origStrokes.length > 0) {
			this.baseSceneVersion += 1;
		}
		for (const item of state.items) {
			item.group.rect = { ...item.origRect };
		}
		state.offsetX = 0;
		state.offsetY = 0;
		if (state.undoTaken) {
			this.undoStack.pop();
			this.undoCount = this.undoStack.length;
		}
		this.isDraggingGroup = false;
		this.draggingGroup = null;
		this.activePointerId = null;
		this.scheduleRender();
	}

	private trySetPointerCapture(target: Element, pointerId: number): void {
		try {
			target.setPointerCapture(pointerId);
		} catch {
			// Ignore synthetic PointerEvents without an active pointer
		}
	}

	private tryReleasePointerCapture(target: Element | null, pointerId: number): void {
		try {
			if (target?.hasPointerCapture(pointerId)) {
				target.releasePointerCapture(pointerId);
			}
		} catch {
			// Ignore synthetic PointerEvents without an active pointer
		}
	}

	private findLinkAt(wx: number, wy: number): CaptureLink | undefined {
		const threshold = 10 / this.camera.zoom;
		const edgePad = 5 / this.camera.zoom;
		let closest: CaptureLink | undefined;
		let closestDist = threshold;
		const captureById = this.captureById;
		for (const link of this.links) {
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

	private updateLinkDragTarget(wx: number, wy: number): void {
		if (!this.linkDrag) return;
		this.linkDrag.currentWorld = { x: wx, y: wy };
		const hit = this.findCaptureGroupAt(wx, wy);
		if (hit && hit.id !== this.linkDrag.fromId) {
			if (this.canCreateLink(this.linkDrag.fromId, hit.id)) {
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
		if (e.button !== 0 || !this.canvasEl) return;
		e.stopPropagation();
		const target = e.currentTarget;
		if (target instanceof HTMLElement) {
			this.trySetPointerCapture(target, e.pointerId);
		}
		this.activePointerId = e.pointerId;
		this.lastLinkDragStart = { x: e.clientX, y: e.clientY };
		this.lastLinkDragMoved = false;
		this.refreshCanvasRect();
		const { wx, wy } = this.getCanvasPoint(e);
		this.linkDrag = {
			fromId: group.id,
			currentWorld: { x: wx, y: wy },
			targetId: null,
			invalidTargetId: null
		};
		this.selectedLinkId = null;
		this.scheduleRender();
	};

	moveHandleLinkDrag = (e: PointerEvent): void => {
		if (!this.linkDrag || this.activePointerId !== e.pointerId || !this.canvasEl) return;
		if (
			this.lastLinkDragStart &&
			Math.hypot(e.clientX - this.lastLinkDragStart.x, e.clientY - this.lastLinkDragStart.y) > 4
		) {
			this.lastLinkDragMoved = true;
		}
		const { wx, wy } = this.getCanvasPoint(e);
		this.updateLinkDragTarget(wx, wy);
		this.scheduleRender();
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
				this.announce('Linked captures into a derivation chain.');
			}
		} else {
			this.scheduleRender();
		}
	};

	startHandleDrag = (e: PointerEvent, group: CaptureGroup): void => {
		if (e.button !== 0) return;
		e.stopPropagation();
		if (!this.selectedCaptureSet.has(group.id)) {
			this.selectedCaptureIds = [group.id];
			this.selectedImageIds = [];
		}
		const target = e.currentTarget;
		if (target instanceof HTMLElement) {
			this.trySetPointerCapture(target, e.pointerId);
		}
		this.activePointerId = e.pointerId;
		this.lastHandleDragMoved = false;
		const groupsToMove = this.captureGroups.filter((g) => this.selectedCaptureSet.has(g.id));
		const imagesToMove = this.images.filter((img) => this.selectedImageSet.has(img.id));
		this.draggingGroup = this.createGroupDragState(groupsToMove, imagesToMove, {
			x: e.clientX / this.camera.zoom,
			y: e.clientY / this.camera.zoom
		});
		this.scheduleRender();
	};

	moveHandleDrag = (e: PointerEvent): void => {
		if (!this.draggingGroup || this.activePointerId !== e.pointerId) return;
		this.applyGroupDrag(
			this.draggingGroup,
			e.clientX / this.camera.zoom,
			e.clientY / this.camera.zoom
		);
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
		if (!this.canvasEl) return;
		if (
			this.effectiveMode !== 'select' &&
			this.effectiveMode !== 'capture' &&
			!e.ctrlKey &&
			!e.metaKey
		) {
			return;
		}
		const { wx, wy } = this.getCanvasPoint(e);
		const hit = this.findCaptureGroupAt(wx, wy);
		if (hit) {
			this.toggleCapturePopover(hit.id);
		}
	};

	handlePopoverDblClick = (e: MouseEvent, group: CaptureGroup): void => {
		if (group.zoomed) return;
		if (
			e.target instanceof Element &&
			e.target.closest('button, a, input, textarea, select, label')
		) {
			return;
		}
		this.toggleCapturePopover(group.id);
	};

	handlePointerDown = (e: PointerEvent): void => {
		if (!this.canvasEl) return;
		if (this.activePointerId !== null) return;

		const shouldPan = e.button === 1 || this.spacePressed;
		if (!shouldPan && e.button !== 0) return;

		this.activePointerId = e.pointerId;
		this.trySetPointerCapture(this.canvasEl, e.pointerId);
		this.refreshCanvasRect();

		const { sx, sy, wx, wy } = this.getCanvasPoint(e);

		if (shouldPan) {
			this.isPanning = true;
			this.panLastScreen = { x: sx, y: sy };
			return;
		}

		if (this.linkingFromCaptureId) {
			const captureHit = this.findCaptureGroupAt(wx, wy);
			this.tryReleasePointerCapture(this.canvasEl, e.pointerId);
			this.activePointerId = null;
			if (captureHit && this.canCreateLink(this.linkingFromCaptureId, captureHit.id)) {
				this.completeLinkSelection(captureHit.id);
			} else {
				this.cancelLinkPicker();
			}
			return;
		}

		if (this.mode === 'select' || e.ctrlKey || e.metaKey) {
			const captureHit = this.findCaptureGroupAt(wx, wy);
			const imageHit = captureHit ? undefined : this.findImageAt(wx, wy);
			const isMultiModifier = e.ctrlKey || e.metaKey || e.shiftKey;
			if (captureHit) {
				let toggleOnClick: { kind: 'capture' | 'image'; id: string } | null = null;
				flushSync(() => {
					if (isMultiModifier) {
						if (this.selectedCaptureSet.has(captureHit.id)) {
							toggleOnClick = { kind: 'capture', id: captureHit.id };
						} else {
							this.selectedCaptureIds = [...this.selectedCaptureIds, captureHit.id];
						}
					} else if (!this.selectedCaptureSet.has(captureHit.id)) {
						this.selectedCaptureIds = [captureHit.id];
						this.selectedImageIds = [];
					}
					this.selectedLinkId = null;
				});
				const activeCaptureSet = new SvelteSet(this.selectedCaptureIds);
				const activeImageSet = new SvelteSet(this.selectedImageIds);
				const groupsToMove = this.captureGroups.filter((g) => activeCaptureSet.has(g.id));
				const imagesToMove = this.images.filter((img) => activeImageSet.has(img.id));
				this.draggingGroup = this.createGroupDragState(
					groupsToMove,
					imagesToMove,
					{ x: wx, y: wy },
					toggleOnClick
				);
			} else if (imageHit) {
				let toggleOnClick: { kind: 'capture' | 'image'; id: string } | null = null;
				flushSync(() => {
					if (isMultiModifier) {
						if (this.selectedImageSet.has(imageHit.id)) {
							toggleOnClick = { kind: 'image', id: imageHit.id };
						} else {
							this.selectedImageIds = [...this.selectedImageIds, imageHit.id];
						}
					} else if (!this.selectedImageSet.has(imageHit.id)) {
						this.selectedImageIds = [imageHit.id];
						this.selectedCaptureIds = [];
					}
					this.selectedLinkId = null;
				});
				const activeCaptureSet = new SvelteSet(this.selectedCaptureIds);
				const activeImageSet = new SvelteSet(this.selectedImageIds);
				const groupsToMove = this.captureGroups.filter((g) => activeCaptureSet.has(g.id));
				const imagesToMove = this.images.filter((img) => activeImageSet.has(img.id));
				this.draggingGroup = this.createGroupDragState(
					groupsToMove,
					imagesToMove,
					{ x: wx, y: wy },
					toggleOnClick
				);
			} else {
				const linkHit = this.findLinkAt(wx, wy);
				if (linkHit) {
					this.selectedLinkId = linkHit.id;
					this.selectedCaptureIds = [];
					this.selectedImageIds = [];
				} else if (!isMultiModifier) {
					this.selectedCaptureIds = [];
					this.selectedImageIds = [];
					this.selectedLinkId = null;
				}
			}
			this.scheduleRender();
		} else if (this.mode === 'link') {
			const captureHit = this.findCaptureGroupAt(wx, wy);
			if (captureHit) {
				this.linkDrag = {
					fromId: captureHit.id,
					currentWorld: { x: wx, y: wy },
					targetId: null,
					invalidTargetId: null
				};
				this.selectedLinkId = null;
			} else {
				const linkHit = this.findLinkAt(wx, wy);
				this.selectedLinkId = linkHit ? linkHit.id : null;
				this.selectedCaptureIds = [];
				this.selectedImageIds = [];
			}
			this.scheduleRender();
		} else if (this.mode === 'write') {
			const pt: Point = { x: wx, y: wy, pressure: this.getPressure(e) };
			this.strokeSmoother = new StrokeSmoother();
			const initialPoints = this.strokeSmoother.start(pt, e.timeStamp);
			this.activeStroke = {
				id: crypto.randomUUID(),
				points: initialPoints,
				bounds: computeBounds(initialPoints, this.penWidth),
				color: STROKE_COLOR,
				baseWidth: this.penWidth
			};
			this.scheduleRender();
		} else if (this.mode === 'erase') {
			this.isErasing = true;
			this.eraseSnapshotTaken = false;
			this.eraseAt(wx, wy);
		} else {
			this.selectionStart = { x: wx, y: wy };
			this.selectionRect = { x: wx, y: wy, width: 0, height: 0 };
			this.scheduleRender();
		}
	};

	handlePointerMove = (e: PointerEvent): void => {
		if (!this.canvasEl) return;

		if (this.activePointerId === null) {
			if (this.effectiveMode !== 'select' && this.effectiveMode !== 'link') {
				if (
					this.hoveredCaptureId !== null ||
					this.hoveredImageId !== null ||
					this.hoveredLinkId !== null
				) {
					this.hoveredCaptureId = null;
					this.hoveredImageId = null;
					this.hoveredLinkId = null;
					this.scheduleRender();
				}
				return;
			}
			const { wx, wy } = this.getCanvasPoint(e);
			const captureHit = this.findCaptureGroupAt(wx, wy);
			const imageHit =
				this.effectiveMode === 'select' && !captureHit ? this.findImageAt(wx, wy) : undefined;
			const linkHit = !captureHit && !imageHit ? this.findLinkAt(wx, wy) : undefined;
			const nextCaptureHover = captureHit ? captureHit.id : null;
			const nextImageHover = imageHit ? imageHit.id : null;
			const nextLinkHover = linkHit ? linkHit.id : null;
			if (
				nextCaptureHover !== this.hoveredCaptureId ||
				nextImageHover !== this.hoveredImageId ||
				nextLinkHover !== this.hoveredLinkId
			) {
				this.hoveredCaptureId = nextCaptureHover;
				this.hoveredImageId = nextImageHover;
				this.hoveredLinkId = nextLinkHover;
				this.scheduleRender();
			}
			return;
		}

		if (this.activePointerId !== e.pointerId) return;

		const { sx, sy, wx, wy } = this.getCanvasPoint(e);

		if (this.linkDrag) {
			this.updateLinkDragTarget(wx, wy);
			this.scheduleRender();
			return;
		}

		if (this.draggingGroup) {
			this.applyGroupDrag(this.draggingGroup, wx, wy);
			return;
		}

		if (this.isPanning && this.panLastScreen) {
			const dx = sx - this.panLastScreen.x;
			const dy = sy - this.panLastScreen.y;
			this.camera = {
				...this.camera,
				x: this.camera.x - dx / this.camera.zoom,
				y: this.camera.y - dy / this.camera.zoom
			};
			this.panLastScreen = { x: sx, y: sy };
			this.scheduleRender();
			return;
		}

		if (this.activeStroke && this.strokeSmoother) {
			const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
			const samples = coalesced.length > 0 ? coalesced : [e];
			const minSpacing = MIN_STROKE_SCREEN_SPACING / this.camera.zoom;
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
				this.scheduleRender();
			}
			return;
		}

		if (this.isErasing) {
			this.eraseAt(wx, wy);
			return;
		}

		if (this.selectionStart) {
			this.selectionRect = normalizeRect(this.selectionStart.x, this.selectionStart.y, wx, wy);
			this.scheduleRender();
		}
	};

	finishPointer = (e: PointerEvent): void => {
		if (this.activePointerId !== e.pointerId) return;
		this.tryReleasePointerCapture(this.canvasEl, e.pointerId);
		this.activePointerId = null;

		if (this.linkDrag) {
			const drag = this.linkDrag;
			this.linkDrag = null;
			if (drag.targetId) {
				this.createLink(drag.fromId, drag.targetId);
			} else {
				this.scheduleRender();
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

		if (this.isPanning) {
			this.isPanning = false;
			this.panLastScreen = null;
			this.schedulePersist('camera');
			return;
		}

		if (this.isErasing) {
			this.isErasing = false;
			this.eraseSnapshotTaken = false;
			return;
		}

		if (this.activeStroke) {
			if (this.strokeSmoother) {
				const tail = this.strokeSmoother.finish(MIN_STROKE_SCREEN_SPACING / this.camera.zoom);
				if (tail.length > 0) {
					this.activeStroke.points.push(...tail);
				}
				this.strokeSmoother = null;
			}
			this.pushUndoSnapshot();
			this.activeStroke.bounds = computeBounds(
				this.activeStroke.points,
				this.activeStroke.baseWidth
			);
			const committedStroke = this.activeStroke;
			this.strokes.push(committedStroke);
			this.activeStroke = null;
			this.strokeCount = this.strokes.length;
			this.markStrokesDirty([committedStroke.id]);
			this.scheduleRender();
			this.schedulePersist('strokes');
			return;
		}

		if (this.selectionStart && this.selectionRect) {
			const finalRect = this.selectionRect;
			this.selectionStart = null;
			this.selectionRect = null;
			this.scheduleRender();

			if (finalRect.width >= MIN_CAPTURE_SIZE && finalRect.height >= MIN_CAPTURE_SIZE) {
				const intersectsImage = this.images.some((img) => rectsIntersect(img.rect, finalRect));
				if (intersectsImage) {
					// Keep the exact user-drawn crop when capturing over a screenshot/image
					const group: CaptureGroup = {
						id: crypto.randomUUID(),
						rect: finalRect,
						modelLabel: this.host.getActiveModelSummary(),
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
					this.captureGroups.push(group);
					this.selectedCaptureIds = [group.id];
					this.selectedImageIds = [];
					const reactiveGroup = this.captureGroups[this.captureGroups.length - 1];
					this.scheduleRender();
					this.schedulePersist('captures');
					void this.runCaptureGroup(reactiveGroup);
				} else {
					const tightRect = shrinkRectToStrokes(this.strokes, finalRect);
					if (tightRect) {
						const paddedRect: Rect = {
							x: tightRect.x - CAPTURE_PADDING,
							y: tightRect.y - CAPTURE_PADDING,
							width: tightRect.width + CAPTURE_PADDING * 2,
							height: tightRect.height + CAPTURE_PADDING * 2
						};
						const group: CaptureGroup = {
							id: crypto.randomUUID(),
							rect: paddedRect,
							modelLabel: this.host.getActiveModelSummary(),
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
						this.captureGroups.push(group);
						this.selectedCaptureIds = [group.id];
						this.selectedImageIds = [];
						const reactiveGroup = this.captureGroups[this.captureGroups.length - 1];
						const prefersReducedMotion =
							typeof window !== 'undefined' &&
							window.matchMedia('(prefers-reduced-motion: reduce)').matches;
						if (!prefersReducedMotion) {
							this.shrinkAnims[group.id] = {
								from: finalRect,
								to: paddedRect,
								start: performance.now(),
								duration: 180
							};
						}
						this.scheduleRender();
						this.schedulePersist('captures');
						void this.runCaptureGroup(reactiveGroup);
					}
				}
			} else {
				const captureHit = this.findCaptureGroupAt(finalRect.x, finalRect.y);
				if (captureHit) {
					this.selectedCaptureIds = [captureHit.id];
					this.selectedImageIds = [];
				} else {
					const imageHit = this.findImageAt(finalRect.x, finalRect.y);
					this.selectedCaptureIds = [];
					this.selectedImageIds = imageHit ? [imageHit.id] : [];
				}
				this.scheduleRender();
			}
		}
	};

	handleWheel = (e: WheelEvent): void => {
		if (!this.canvasEl) return;
		e.preventDefault();
		const rect = this.getCanvasRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const zoomFactor = Math.exp(-e.deltaY * 0.0015);
		this.camera = zoomAtPoint(this.camera, sx, sy, zoomFactor);
		this.scheduleRender();
		this.schedulePersist('camera');
	};

	private restoreSnapshot(snapshot: HistorySnapshot): void {
		const prevStrokesById: Record<string, Stroke | undefined> = {};
		for (const s of this.strokes) {
			prevStrokesById[s.id] = s;
		}
		const nextStrokeIds: Record<string, true> = {};
		const changedStrokeIds: string[] = [];
		for (const stroke of snapshot.strokes) {
			nextStrokeIds[stroke.id] = true;
			const prev = prevStrokesById[stroke.id];
			if (
				!prev ||
				prev.bounds.x !== stroke.bounds.x ||
				prev.bounds.y !== stroke.bounds.y ||
				prev.bounds.width !== stroke.bounds.width ||
				prev.bounds.height !== stroke.bounds.height ||
				prev.points.length !== stroke.points.length ||
				prev.color !== stroke.color ||
				prev.baseWidth !== stroke.baseWidth
			) {
				changedStrokeIds.push(stroke.id);
			}
		}
		const removedStrokeIds: string[] = [];
		for (const id of Object.keys(prevStrokesById)) {
			if (!nextStrokeIds[id]) {
				removedStrokeIds.push(id);
			}
		}
		if (changedStrokeIds.length > 0) this.markStrokesDirty(changedStrokeIds);
		if (removedStrokeIds.length > 0) this.markStrokesDeleted(removedStrokeIds);

		const prevImagesById: Record<string, CanvasImage | undefined> = {};
		for (const img of this.images) {
			prevImagesById[img.id] = img;
		}
		const nextImageIds: Record<string, true> = {};
		const changedImageIds: string[] = [];
		for (const img of snapshot.images) {
			nextImageIds[img.id] = true;
			const prev = prevImagesById[img.id];
			if (
				!prev ||
				prev.rect.x !== img.rect.x ||
				prev.rect.y !== img.rect.y ||
				prev.rect.width !== img.rect.width ||
				prev.rect.height !== img.rect.height ||
				prev.persistedBlob !== img.persistedBlob
			) {
				changedImageIds.push(img.id);
			}
		}
		const removedImageIds: string[] = [];
		for (const id of Object.keys(prevImagesById)) {
			if (!nextImageIds[id]) {
				removedImageIds.push(id);
			}
		}
		if (changedImageIds.length > 0) this.markImagesDirty(changedImageIds);
		if (removedImageIds.length > 0) this.markImagesDeleted(removedImageIds);

		this.strokes = snapshot.strokes;
		this.strokeCount = this.strokes.length;
		this.images = snapshot.images;
		this.baseSceneVersion += 1;
		this.captureGroups = snapshot.captureGroups;
		this.links = snapshot.links;
		const pruned = pruneSelectionToSnapshot(
			snapshot,
			this.selectedCaptureIds,
			this.selectedImageIds,
			this.selectedLinkId
		);
		this.selectedCaptureIds = pruned.selectedCaptureIds;
		this.selectedImageIds = pruned.selectedImageIds;
		this.selectedLinkId = pruned.selectedLinkId;
		if (this.movingCaptureId && !this.captureGroups.some((g) => g.id === this.movingCaptureId)) {
			this.movingCaptureId = null;
		}
		if (
			this.linkingFromCaptureId &&
			!this.captureGroups.some((g) => g.id === this.linkingFromCaptureId)
		) {
			this.linkingFromCaptureId = null;
		}
		this.syncOpenChainState();
		this.undoCount = this.undoStack.length;
		this.redoCount = this.redoStack.length;
		this.scheduleRender();
		this.schedulePersist('strokes', 'images', 'captures', 'links');
	}

	undo = (): void => {
		const previous = this.undoStack.pop();
		if (!previous) return;
		pushBoundedSnapshot(this.redoStack, this.createHistorySnapshot());
		this.restoreSnapshot(previous);
	};

	redo = (): void => {
		const next = this.redoStack.pop();
		if (!next) return;
		pushBoundedSnapshot(this.undoStack, this.createHistorySnapshot());
		this.restoreSnapshot(next);
	};

	clearCanvas = (): void => {
		if (this.strokes.length === 0 && this.captureGroups.length === 0 && this.images.length === 0) {
			return;
		}
		this.pushUndoSnapshot();
		if (this.strokes.length > 0) {
			this.markStrokesDeleted(this.strokes.map((s) => s.id));
		}
		if (this.images.length > 0) {
			this.markImagesDeleted(this.images.map((img) => img.id));
		}
		this.strokes = [];
		this.activeStroke = null;
		this.strokeSmoother = null;
		this.strokeCount = 0;
		for (const id of Object.keys(this.captureAbortControllers)) {
			this.captureAbortControllers[id]?.abort();
			delete this.captureAbortControllers[id];
		}
		for (const id of Object.keys(this.shrinkAnims)) {
			delete this.shrinkAnims[id];
		}
		this.images = [];
		this.baseSceneVersion += 1;
		this.selectedImageIds = [];
		this.hoveredImageId = null;
		this.captureGroups = [];
		this.selectedCaptureIds = [];
		this.links = [];
		this.selectedLinkId = null;
		this.hoveredLinkId = null;
		this.openChainId = null;
		this.zoomedChainId = null;
		this.linkDrag = null;
		this.movingCaptureId = null;
		this.linkingFromCaptureId = null;
		this.hiddenCaptureIds = [];
		this.scheduleRender();
		this.schedulePersist('strokes', 'images', 'captures', 'links');
	};

	clearAllData = async (): Promise<void> => {
		this.clearGeneration += 1;
		if (this.saveTimer !== null) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		this.dirtySlices = {};
		this.clearDirtyEntityTracking();
		for (const id of Object.keys(this.captureAbortControllers)) {
			this.captureAbortControllers[id]?.abort();
			delete this.captureAbortControllers[id];
		}
		for (const id of Object.keys(this.shrinkAnims)) {
			delete this.shrinkAnims[id];
		}
		this.strokes = [];
		this.activeStroke = null;
		this.strokeSmoother = null;
		this.strokeCount = 0;
		this.images = [];
		this.baseSceneVersion += 1;
		this.selectedImageIds = [];
		this.hoveredImageId = null;
		this.captureGroups = [];
		this.selectedCaptureIds = [];
		this.links = [];
		this.selectedLinkId = null;
		this.hoveredLinkId = null;
		this.openChainId = null;
		this.zoomedChainId = null;
		this.linkDrag = null;
		this.movingCaptureId = null;
		this.linkingFromCaptureId = null;
		this.hiddenCaptureIds = [];
		this.undoStack = [];
		this.redoStack = [];
		this.undoCount = 0;
		this.redoCount = 0;
		this.copiedCaptures = null;
		this.camera = { x: 0, y: 0, zoom: 1 };
		this.scheduleRender();
		await deleteCanvasDatabase();
	};

	panBy = (screenDx: number, screenDy: number): void => {
		this.camera = {
			...this.camera,
			x: this.camera.x + screenDx / this.camera.zoom,
			y: this.camera.y + screenDy / this.camera.zoom
		};
		this.scheduleRender();
		this.schedulePersist('camera');
	};

	resetView = (): void => {
		this.camera = { x: 0, y: 0, zoom: 1 };
		this.announce('Canvas view reset to 100%.');
		this.scheduleRender();
		this.schedulePersist('camera');
	};

	fitAllContent = (): void => {
		if (!this.canvasEl) return;
		const rects: Rect[] = [
			...this.strokes.map((s) => s.bounds),
			...this.images.map((img) => img.rect),
			...this.captureGroups.map((g) => g.rect)
		];
		if (rects.length === 0) {
			this.resetView();
			return;
		}
		this.camera = fitCameraToRects(rects, this.canvasEl.clientWidth, this.canvasEl.clientHeight);
		this.scheduleRender();
		this.schedulePersist('camera');
	};

	focusCapture = (id: string): void => {
		const group = this.captureById.get(id);
		if (!group || !this.canvasEl) return;
		this.selectedCaptureIds = [group.id];
		this.selectedImageIds = [];
		this.selectedLinkId = null;
		this.openChainId = null;
		group.open = true;
		this.camera = fitCameraToRects(
			[group.rect],
			this.canvasEl.clientWidth,
			this.canvasEl.clientHeight
		);
		this.scheduleRender();
		this.schedulePersist('camera');
	};

	focusChain = (chainId: string): void => {
		const chain = this.chains.find((c) => c.id === chainId);
		if (!chain || !this.canvasEl) return;
		this.openChainId = chain.id;
		this.selectedCaptureIds = [...chain.orderedIds];
		this.selectedImageIds = [];
		this.selectedLinkId = null;
		this.camera = fitCameraToRects(
			[chain.bounds],
			this.canvasEl.clientWidth,
			this.canvasEl.clientHeight
		);
		this.scheduleRender();
		this.schedulePersist('camera');
	};

	closePopover = (id?: string): void => {
		let changed = false;
		for (const group of this.captureGroups) {
			if ((group.open || group.zoomed) && (id === undefined || group.id === id)) {
				group.open = false;
				group.zoomed = false;
				changed = true;
			}
		}
		if (id === undefined && (this.openChainId !== null || this.zoomedChainId !== null)) {
			this.openChainId = null;
			this.zoomedChainId = null;
			changed = true;
		}
		if (changed) {
			this.scheduleRender();
		}
	};

	copyForLlm = async (group: CaptureGroup): Promise<void> => {
		if (!group.latex.trim()) return;
		await navigator.clipboard.writeText(formatForLlm(group.latex));
		announcePolite('Copied LaTeX for LLM to clipboard.');
		group.copied = true;
		setTimeout(() => {
			group.copied = false;
		}, 1500);
	};

	private hasOpenNativeDialog(): boolean {
		return typeof document !== 'undefined' && document.querySelector('dialog[open]') !== null;
	}

	handleKeyDown = (e: KeyboardEvent): void => {
		this.ctrlPressed = e.ctrlKey || e.metaKey;

		if (this.host.isModalOpen() || this.hasOpenNativeDialog()) {
			return;
		}

		if (this.movingCaptureId !== null && !isTypingTarget(e.target)) {
			const nudgeStep = e.shiftKey ? 40 : 12;
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				this.nudgeCapture(this.movingCaptureId, 0, -nudgeStep);
				return;
			}
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				this.nudgeCapture(this.movingCaptureId, 0, nudgeStep);
				return;
			}
			if (e.key === 'ArrowLeft') {
				e.preventDefault();
				this.nudgeCapture(this.movingCaptureId, -nudgeStep, 0);
				return;
			}
			if (e.key === 'ArrowRight') {
				e.preventDefault();
				this.nudgeCapture(this.movingCaptureId, nudgeStep, 0);
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				this.exitMoveMode();
				return;
			}
			if (
				e.key === 'Enter' &&
				!(e.target instanceof Element && e.target.closest('[data-move-nudge]'))
			) {
				e.preventDefault();
				this.exitMoveMode();
				return;
			}
		}

		if (e.key === 'Escape') {
			e.preventDefault();
			if (this.linkingFromCaptureId !== null) {
				this.cancelLinkPicker();
				return;
			}
			if (this.host.isSettingsOpen()) {
				this.host.closeSettings();
				return;
			}
			if (this.draggingGroup) {
				this.cancelGroupDragState(this.draggingGroup);
				return;
			}
			if (this.linkDrag) {
				this.linkDrag = null;
				this.scheduleRender();
				return;
			}
			if (this.selectionStart || this.selectionRect) {
				this.selectionStart = null;
				this.selectionRect = null;
				this.scheduleRender();
				return;
			}
			if (this.zoomedChainId !== null) {
				this.zoomedChainId = null;
				return;
			}
			if (this.openChainId !== null) {
				this.openChainId = null;
				return;
			}
			const openGroups = this.captureGroups.filter((g) => g.open || g.zoomed);
			if (openGroups.length > 0) {
				this.hiddenCaptureIds = openGroups.map((g) => g.id);
				this.closePopover();
			} else if (this.hiddenCaptureIds.length > 0) {
				const restoreSet: Record<string, true> = {};
				for (const id of this.hiddenCaptureIds) {
					restoreSet[id] = true;
				}
				for (const group of this.captureGroups) {
					if (restoreSet[group.id]) {
						group.open = true;
					}
				}
				this.hiddenCaptureIds = [];
				this.scheduleRender();
			} else if (this.captureGroups.length > 0) {
				for (const group of this.captureGroups) {
					group.open = true;
				}
				this.scheduleRender();
			} else if (this.hasSelection) {
				this.selectedCaptureIds = [];
				this.selectedImageIds = [];
				this.selectedLinkId = null;
				this.scheduleRender();
			}
			return;
		}

		if (isTypingTarget(e.target)) return;

		const command = resolveWorkspaceCommand(e, {
			singleKeyShortcuts: this.host.areSingleKeyShortcutsEnabled?.() ?? true,
			isInteractiveTarget: isInteractiveControlTarget(e.target),
			isCanvasFocused: this.canvasEl !== null && e.target === this.canvasEl
		});
		if (!command) return;

		switch (command.type) {
			case 'pan-hold':
				e.preventDefault();
				this.spacePressed = true;
				break;
			case 'pan':
				e.preventDefault();
				this.panBy(command.dx, command.dy);
				break;
			case 'undo':
				e.preventDefault();
				this.undo();
				break;
			case 'redo':
				e.preventDefault();
				this.redo();
				break;
			case 'copy':
				if (window.getSelection()?.toString()) return;
				if (!this.hasSelection) return;
				e.preventDefault();
				this.copySelectedCaptureGroups();
				break;
			case 'mode':
				this.mode = command.mode;
				break;
			case 'request-clear':
				e.preventDefault();
				this.host.requestClear();
				break;
			case 'delete-selected':
				if (!this.hasSelection) return;
				e.preventDefault();
				this.deleteSelectedCaptureGroups();
				break;
			case 'fit-all':
				e.preventDefault();
				this.fitAllContent();
				break;
			case 'reset-view':
				this.resetView();
				break;
			case 'toggle-sidebar':
				this.host.toggleSidebar();
				break;
		}
	};

	handleKeyUp = (e: KeyboardEvent): void => {
		this.ctrlPressed = e.ctrlKey || e.metaKey;
		if (e.code === 'Space') {
			this.spacePressed = false;
		}
	};

	handleWindowBlur = (): void => {
		this.ctrlPressed = false;
		this.spacePressed = false;
		this.movingCaptureId = null;
		this.linkingFromCaptureId = null;
	};

	dispose = (): void => {
		this.disposed = true;
		for (const id of Object.keys(this.captureAbortControllers)) {
			this.captureAbortControllers[id]?.abort();
			delete this.captureAbortControllers[id];
		}
		if (this.saveTimer !== null) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		if (this.announcementTimer !== null) {
			clearTimeout(this.announcementTimer);
			this.announcementTimer = null;
		}
	};
}
