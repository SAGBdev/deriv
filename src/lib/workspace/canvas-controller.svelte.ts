import { flushSync, untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
import { exportRegionToPng } from '#lib/canvas/export.ts';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import { formatForLlm } from '#lib/ocr/latex.ts';
import { computeOcrStrokeWidth } from '#lib/ocr/preprocess.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';
import {
	CanvasCameraController,
	MAX_CAMERA_ZOOM,
	MIN_CAMERA_ZOOM
} from './canvas-camera-controller.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasDraftCaptureController } from './canvas-draft-capture.ts';
import { CanvasInputStateMachine } from './canvas-input-state-machine.ts';
import { CanvasKeyboardRouter } from './canvas-keyboard-router.ts';
import { CanvasMediaIngestion } from './canvas-media-ingestion.ts';
import { CanvasOcrRunner } from './canvas-ocr-runner.ts';
import { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
import { CanvasSelectionModes } from './canvas-selection-modes.ts';
import {
	browserOpenImageFilePicker,
	browserRunViewTransition,
	CanvasViewportAdapter
} from './canvas-viewport-adapter.ts';
import type { CaptureChain } from './graph.ts';
import { renderWorkspaceCanvas } from './renderer.ts';
import type {
	CanvasControllerHost,
	CanvasImage,
	CaptureGroup,
	CaptureLink,
	ChainFormat,
	WorkspaceMode
} from './types.ts';
import { PEN_SIZES } from './types.ts';
import { ViewportImageDecoder } from './viewport-image-decoder.ts';

export type { CanvasControllerHost } from './types.ts';

export class CanvasController {
	mode = $state<WorkspaceMode>('write');
	penWidth = $state<number>(PEN_SIZES[1].width);
	camera = $state<Camera>({ x: 0, y: 0, zoom: 1 });
	spacePressed = $state(false);
	ctrlPressed = $state(false);
	isPanning = $state(false);
	selectedImageIds = $state<string[]>([]);
	hoveredImageId = $state<string | null>(null);
	selectedCaptureIds = $state<string[]>([]);
	hoveredCaptureId = $state<string | null>(null);
	selectedLinkId = $state<string | null>(null);
	hoveredLinkId = $state<string | null>(null);
	openChainId = $state<string | null>(null);
	zoomedChainId = $state<string | null>(null);
	chainFormat = $state<ChainFormat>('aligned');
	copiedChainId = $state<string | null>(null);
	transitioningCaptureId = $state<string | null>(null);
	movingCaptureId = $state<string | null>(null);
	linkingFromCaptureId = $state<string | null>(null);
	draftCaptureRect = $state<Rect | null>(null);
	statusAnnouncement = $state<string>('');
	isDragOver = $state(false);
	viewportWidth = $state(0);
	viewportHeight = $state(0);

	private readonly doc = new CanvasDocumentState();
	private readonly persistence: CanvasPersistenceManager;
	private readonly ocr: CanvasOcrRunner;
	private readonly viewport: CanvasViewportAdapter;
	private readonly cameraController: CanvasCameraController;
	private readonly draftCapture: CanvasDraftCaptureController;
	private readonly selectionModes: CanvasSelectionModes;
	private readonly mediaIngestion: CanvasMediaIngestion;
	private readonly input: CanvasInputStateMachine;
	private readonly keyboard: CanvasKeyboardRouter;
	private readonly imageDecoder: ViewportImageDecoder;
	private readonly host: CanvasControllerHost;
	private disposed = false;
	private clearGeneration = 0;
	private announcementTimer: ReturnType<typeof setTimeout> | null = null;

	get strokeCount() {
		return this.doc.strokeCount;
	}
	get undoCount() {
		return this.doc.undoCount;
	}
	get redoCount() {
		return this.doc.redoCount;
	}
	get images() {
		return this.doc.images;
	}
	set images(v: CanvasImage[]) {
		this.doc.images = v;
	}
	get captureGroups() {
		return this.doc.captureGroups;
	}
	set captureGroups(v: CaptureGroup[]) {
		this.doc.captureGroups = v;
	}
	get links() {
		return this.doc.links;
	}
	set links(v: CaptureLink[]) {
		this.doc.links = v;
	}
	get captureById() {
		return this.doc.captureById;
	}
	get chains() {
		return this.doc.chains;
	}
	get hasContent() {
		return this.doc.hasContent;
	}

	readonly effectiveMode = $derived<WorkspaceMode>(this.ctrlPressed ? 'select' : this.mode);
	readonly selectedImageSet = $derived(new SvelteSet(this.selectedImageIds));
	readonly selectedCaptureSet = $derived(new SvelteSet(this.selectedCaptureIds));
	readonly hasSelection = $derived(
		this.selectedCaptureIds.length > 0 ||
			this.selectedImageIds.length > 0 ||
			this.selectedLinkId !== null
	);
	readonly hasHoverTarget = $derived(
		this.hoveredCaptureId !== null || this.hoveredImageId !== null || this.hoveredLinkId !== null
	);
	readonly zoomPercent = $derived(Math.round(this.camera.zoom * 100));
	readonly canZoomIn = $derived(this.camera.zoom < MAX_CAMERA_ZOOM - 1e-6);
	readonly canZoomOut = $derived(this.camera.zoom > MIN_CAMERA_ZOOM + 1e-6);

	constructor(host: CanvasControllerHost) {
		this.host = host;
		this.persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: this.camera,
				strokes: this.doc.strokes,
				images: this.doc.images,
				captureGroups: this.doc.captureGroups,
				links: this.doc.links
			})
		});
		this.ocr = new CanvasOcrRunner({
			recognizeWithModel: (i, o, opts) => this.host.recognizeWithModel(i, o, opts),
			getModelLabel: (o) => this.host.getModelLabel(o),
			getStrokes: () => this.doc.strokes,
			getImages: () => this.doc.images,
			hasCaptureGroup: (id) => this.doc.captureGroups.some((g) => g.id === id),
			exportRegion: (strokes, rect, options, images) =>
				exportRegionToPng(
					strokes,
					rect,
					{
						...options,
						strokeColorOverride: '#000000',
						strokeWidthOverride: computeOcrStrokeWidth(rect.height)
					},
					images
				),
			onCaptureSettled: () => {
				this.scheduleRender();
				this.persistence.schedulePersist('captures');
			},
			onPersistCaptures: () => this.persistence.schedulePersist('captures')
		});
		this.imageDecoder = new ViewportImageDecoder({
			onDecoded: (imageId, blob, surface) => {
				if (this.disposed) return false;
				const attached = this.doc.attachDecodedImageSurface(imageId, blob, surface);
				if (attached) {
					this.scheduleRender();
				}
				return attached;
			}
		});
		this.viewport = new CanvasViewportAdapter({
			renderFrame: (ctx, canvas, m) => {
				this.imageDecoder.syncViewport(
					this.doc.images,
					this.camera,
					m.viewportWidth,
					m.viewportHeight
				);
				const pointerOverlay = this.input.getRenderOverlayState();
				return renderWorkspaceCanvas(ctx, canvas, {
					camera: this.camera,
					dpr: m.dpr,
					viewportWidth: m.viewportWidth,
					viewportHeight: m.viewportHeight,
					resolvedTheme: this.host.getResolvedTheme(),
					strokes: this.doc.strokes,
					images: this.doc.images,
					selectedImageSet: this.selectedImageSet,
					hoveredImageId: this.hoveredImageId,
					captureGroups: this.doc.captureGroups,
					selectedCaptureSet: this.selectedCaptureSet,
					hoveredCaptureId: this.hoveredCaptureId,
					links: this.doc.links,
					chains: this.doc.chains,
					selectedLinkId: this.selectedLinkId,
					hoveredLinkId: this.hoveredLinkId,
					baseSceneVersion: this.doc.baseSceneVersion,
					activeStroke: pointerOverlay.activeStroke,
					linkDrag: pointerOverlay.linkDrag,
					draggedStrokeOffset: pointerOverlay.draggedStrokeOffset,
					shrinkAnims: this.draftCapture.getShrinkAnims(),
					selectionRect: pointerOverlay.selectionRect ?? this.draftCaptureRect
				});
			},
			onViewportResize: (w, h) => {
				this.viewportWidth = w;
				this.viewportHeight = h;
				untrack(() => {
					this.imageDecoder.syncViewport(this.doc.images, this.camera, w, h);
				});
			}
		});
		this.cameraController = new CanvasCameraController({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			persistence: this.persistence,
			announce: this.announce
		});
		this.draftCapture = new CanvasDraftCaptureController({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			persistence: this.persistence,
			host: this.host,
			runCaptureGroup: (g) => this.ocr.runCaptureGroup(g),
			announce: this.announce
		});
		this.selectionModes = new CanvasSelectionModes({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			persistence: this.persistence,
			announce: this.announce
		});
		this.mediaIngestion = new CanvasMediaIngestion({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			addCanvasImage: (b, a) => this.addCanvasImage(b, a),
			pasteCopiedCaptures: () => this.pasteCopiedCaptures()
		});
		this.input = new CanvasInputStateMachine({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			persistence: this.persistence,
			createCaptureFromRect: (rect, options) =>
				this.draftCapture.createCaptureFromRect(rect, options),
			createLink: (fromId, toId, label) => this.selectionModes.createLink(fromId, toId, label),
			completeLinkSelection: (toId) => this.selectionModes.completeLinkSelection(toId),
			cancelLinkPicker: (announceCancel) => this.selectionModes.cancelLinkPicker(announceCancel),
			toggleCapturePopover: this.toggleCapturePopover,
			announce: this.announce,
			flushSync
		});
		this.keyboard = new CanvasKeyboardRouter({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			host: this.host,
			panBy: this.cameraController.panBy,
			zoomIn: this.cameraController.zoomIn,
			zoomOut: this.cameraController.zoomOut,
			resetView: this.cameraController.resetView,
			fitAllContent: this.cameraController.fitAllContent,
			captureSelectedOrStartDraft: () => {
				this.draftCapture.captureSelectedOrStartDraft();
			},
			nudgeDraftCapture: this.draftCapture.nudgeDraftCapture,
			resizeDraftCapture: this.draftCapture.resizeDraftCapture,
			commitDraftCapture: () => {
				this.draftCapture.commitDraftCapture();
			},
			cancelDraftCapture: this.draftCapture.cancelDraftCapture,
			nudgeCapture: this.nudgeCapture,
			exitMoveMode: this.selectionModes.exitMoveMode,
			cancelLinkPicker: this.selectionModes.cancelLinkPicker,
			cancelActiveGesture: () => this.input.cancelActiveGesture(),
			handleEscapeOverlayOrSelection: () => this.selectionModes.handleEscapeOverlayOrSelection(),
			undo: this.undo,
			redo: this.redo,
			deleteSelectedCaptureGroups: this.deleteSelectedCaptureGroups
		});
	}

	announce = (message: string) => {
		this.statusAnnouncement = message;
		announcePolite(message);
		if (this.announcementTimer !== null) clearTimeout(this.announcementTimer);
		this.announcementTimer = setTimeout(() => {
			if (this.statusAnnouncement === message) this.statusAnnouncement = '';
		}, 3000);
	};
	scheduleRender = () => this.viewport.scheduleRender();
	attachCanvas = (node: HTMLCanvasElement) => {
		let cancelled = false;
		const generation = this.clearGeneration;
		return this.viewport.attachCanvas(node, {
			onAttach: () => {
				void this.persistence.loadHydratedState().then((restored) => {
					if (
						cancelled ||
						this.disposed ||
						this.clearGeneration !== generation ||
						!restored ||
						this.hasContent
					) {
						return;
					}
					this.doc.applyRestoredState(restored);
					this.camera = restored.camera;
					this.scheduleRender();
					this.imageDecoder.syncViewport(
						this.doc.images,
						this.camera,
						this.viewportWidth,
						this.viewportHeight
					);
				});
			},
			onDetach: () => {
				cancelled = true;
				this.imageDecoder.reset();
				this.persistence.cancelPendingSave();
			}
		});
	};

	setMode = (nextMode: WorkspaceMode) => {
		if (nextMode !== 'capture' && this.draftCaptureRect !== null) {
			this.draftCapture.cancelDraftCapture(false);
		}
		this.mode = nextMode;
	};
	setPenWidth = (width: number) => {
		if (this.draftCaptureRect !== null) {
			this.draftCapture.cancelDraftCapture(false);
		}
		this.penWidth = width;
		this.mode = 'write';
	};
	createCaptureFromRect = (rect: Rect) => this.draftCapture.createCaptureFromRect(rect);
	captureSelectedOrStartDraft = () => this.draftCapture.captureSelectedOrStartDraft();
	nudgeDraftCapture = (dx: number, dy: number) => this.draftCapture.nudgeDraftCapture(dx, dy);
	resizeDraftCapture = (dw: number, dh: number) => this.draftCapture.resizeDraftCapture(dw, dh);
	commitDraftCapture = () => this.draftCapture.commitDraftCapture();
	cancelDraftCapture = (announceCancel = true) =>
		this.draftCapture.cancelDraftCapture(announceCancel);
	selectCapture = (id: string) => this.selectionModes.selectCapture(id);
	updateCaptureLatex = (id: string, latex: string) => {
		if (this.doc.updateCaptureLatex(id, latex)) this.persistence.schedulePersist('captures');
	};
	updateCaptureComment = (id: string, comment: string) => {
		if (this.doc.updateCaptureComment(id, comment)) this.persistence.schedulePersist('captures');
	};
	toggleMoveMode = (id: string) => this.selectionModes.toggleMoveMode(id);
	exitMoveMode = (announceExit = true) => this.selectionModes.exitMoveMode(announceExit);
	nudgeCapture = (id: string, dx: number, dy: number) => {
		const res = this.doc.nudgeCapture(id, dx / this.camera.zoom, dy / this.camera.zoom);
		if (!res.moved) return;
		this.scheduleRender();
		this.persistence.persistNudge(res.movedStrokeIds);
	};

	toggleLinkPicker = (fromId: string) => this.selectionModes.toggleLinkPicker(fromId);
	cancelLinkPicker = (announceCancel = true) =>
		this.selectionModes.cancelLinkPicker(announceCancel);
	getEligibleLinkTargets = (fromId: string) => this.doc.getEligibleLinkTargets(fromId);
	completeLinkSelection = (toId: string) => this.selectionModes.completeLinkSelection(toId);
	canCreateLink = (fromId: string, toId: string) => this.doc.canCreateLink(fromId, toId);
	createLink = (fromId: string, toId: string, label = '') =>
		this.selectionModes.createLink(fromId, toId, label);
	deleteLink = (linkId: string) => this.selectionModes.deleteLink(linkId);
	unlinkCapture = (captureId: string) => this.selectionModes.unlinkCapture(captureId);

	toggleChainPopover = (chainId: string) => this.selectionModes.toggleChainPopover(chainId);
	closeChainPopover = () => this.selectionModes.closeChainPopover();
	toggleChainZoom = (chainId: string) => this.selectionModes.toggleChainZoom(chainId);
	setChainFormat = (format: ChainFormat) => (this.chainFormat = format);
	copyChainOutput = async (chain: CaptureChain) => {
		const output = this.doc.composeChainText(chain, this.chainFormat);
		if (!output.trim()) return;
		await navigator.clipboard.writeText(output);
		announcePolite('Copied joined group output to clipboard.');
		this.copiedChainId = chain.id;
		setTimeout(() => {
			if (this.copiedChainId === chain.id) this.copiedChainId = null;
		}, 1500);
	};

	toggleCapturePopover = (id: string) => {
		this.selectionModes.clearHiddenCaptureIds();
		if (this.doc.toggleCapturePopoverState(id)) this.scheduleRender();
	};
	toggleCaptureZoom = (id: string) => {
		if (!this.captureGroups.some((g) => g.id === id)) return;
		(this.host.runViewTransition ?? browserRunViewTransition)(
			() => {
				if (this.doc.toggleCaptureZoomState(id)) this.scheduleRender();
			},
			() => (this.transitioningCaptureId = id),
			() => {
				if (this.transitioningCaptureId === id) this.transitioningCaptureId = null;
			}
		);
	};
	rerunCaptureGroup = (group: CaptureGroup) => this.ocr.rerunCaptureGroup(group);
	setCaptureModelOverride = (group: CaptureGroup, override: OcrModelSelection | null) =>
		this.ocr.setCaptureModelOverride(group, override);

	deleteSelectedCaptureGroups = () => {
		if (!this.hasSelection) return;
		if (
			this.selectedLinkId &&
			this.selectedCaptureIds.length === 0 &&
			this.selectedImageIds.length === 0
		) {
			this.deleteLink(this.selectedLinkId);
			return;
		}
		const result = this.doc.deleteSelection({
			selectedCaptureIds: this.selectedCaptureIds,
			selectedImageSet: this.selectedImageSet,
			selectedLinkId: this.selectedLinkId
		});
		if (!result) return;
		for (const id of Object.keys(result.deletedCaptureIds)) {
			this.ocr.abortCapture(id);
			this.draftCapture.clearShrinkAnim(id);
		}
		this.selectedCaptureIds = [];
		this.selectedImageIds = [];
		this.selectedLinkId = null;
		this.selectionModes.pruneActiveModes();
		this.scheduleRender();
		this.persistence.persistDeleteSelection(result);
	};
	deleteCaptureGroup = (id: string) => {
		this.ocr.abortCapture(id);
		this.draftCapture.clearShrinkAnim(id);
		this.selectedCaptureIds = this.selectedCaptureIds.filter((s) => s !== id);
		const { linksChanged } = this.doc.deleteCaptureGroup(id);
		this.selectionModes.pruneActiveModes();
		this.scheduleRender();
		this.persistence.persistCaptureDelete(linksChanged);
	};

	private pasteCopiedCaptures() {
		const pasted = this.doc.pasteCopiedCaptures(this.viewport.getStageSize(), this.camera);
		if (!pasted) return;
		this.selectedImageIds = pasted.images.map((i) => i.id);
		this.selectedCaptureIds = pasted.captureGroups.map((g) => g.id);
		this.selectedLinkId = null;
		this.scheduleRender();
		this.persistence.persistPasteBundle(pasted);
	}
	private placeCanvasImage(
		canvas: HTMLCanvasElement,
		sourceBlob?: Blob,
		anchorWorld?: { x: number; y: number }
	) {
		const image = this.doc.placeCanvasImage(
			canvas,
			this.viewport.getStageSize(),
			this.camera,
			sourceBlob,
			anchorWorld
		);
		this.selectedImageIds = [image.id];
		this.selectedCaptureIds = [];
		this.scheduleRender();
		const generation = this.clearGeneration;
		this.persistence.compressImageInBackground(canvas, sourceBlob, (blob) => {
			if (this.disposed || this.clearGeneration !== generation) return;
			if (this.doc.reconcileImagePersistedBlob(image.id, blob)) {
				this.persistence.markImagesDirty([image.id]);
				this.persistence.schedulePersist('images');
			}
		});
	}
	private async addCanvasImage(sourceBlob: Blob, anchorWorld?: { x: number; y: number }) {
		this.placeCanvasImage(await this.persistence.decodeImage(sourceBlob), sourceBlob, anchorWorld);
	}
	importImageBlob = async (sourceBlob: Blob) => this.addCanvasImage(sourceBlob);
	importImageCanvas = (canvas: HTMLCanvasElement) => this.placeCanvasImage(canvas);
	openScreenshotPicker = () =>
		(this.host.openImageFilePicker ?? browserOpenImageFilePicker)((file) => {
			void this.addCanvasImage(file);
		});

	private restoreHistory(dir: 'undo' | 'redo') {
		const result = this.doc[dir]({
			selectedCaptureIds: this.selectedCaptureIds,
			selectedImageIds: this.selectedImageIds,
			selectedLinkId: this.selectedLinkId
		});
		if (!result) return;
		this.selectedCaptureIds = result.prunedSelection.selectedCaptureIds;
		this.selectedImageIds = result.prunedSelection.selectedImageIds;
		this.selectedLinkId = result.prunedSelection.selectedLinkId;
		this.selectionModes.pruneActiveModes();
		this.scheduleRender();
		this.persistence.applyRestoreDiffs(result.strokeDiff, result.imageDiff);
	}
	undo = () => this.restoreHistory('undo');
	redo = () => this.restoreHistory('redo');
	clearCanvas = () => {
		if (!this.hasContent) return;
		this.doc.pushUndoSnapshot();
		const { removedStrokeIds, removedImageIds } = this.doc.clearDocument(false);
		this.ocr.abortAll();
		this.input.resetTransientState();
		this.draftCapture.resetTransientState();
		this.cameraController.dispose();
		this.selectionModes.clearHiddenCaptureIds();
		this.selectionModes.clearUiSelectionState();
		this.scheduleRender();
		this.persistence.persistClearDocument(removedStrokeIds, removedImageIds);
	};
	clearAllData = async () => {
		this.clearGeneration += 1;
		this.imageDecoder.reset();
		this.ocr.abortAll();
		this.doc.clearDocument(true);
		this.input.resetTransientState();
		this.draftCapture.resetTransientState();
		this.cameraController.dispose();
		this.selectionModes.clearHiddenCaptureIds();
		this.selectionModes.clearUiSelectionState();
		this.camera = { x: 0, y: 0, zoom: 1 };
		this.scheduleRender();
		await this.persistence.clearAllAndDeleteDatabase();
	};

	panBy = (dx: number, dy: number) => this.cameraController.panBy(dx, dy);
	zoomIn = () => this.cameraController.zoomIn();
	zoomOut = () => this.cameraController.zoomOut();
	resetView = () => this.cameraController.resetView();
	fitAllContent = () => this.cameraController.fitAllContent();
	focusCapture = (id: string) => this.cameraController.focusCapture(id);
	focusChain = (chainId: string) => this.cameraController.focusChain(chainId);
	closePopover = (id?: string) => this.selectionModes.closePopover(id);
	copyForLlm = async (group: CaptureGroup) => {
		if (!group.latex.trim()) return;
		await navigator.clipboard.writeText(formatForLlm(group.latex));
		announcePolite('Copied LaTeX for LLM to clipboard.');
		group.copied = true;
		setTimeout(() => (group.copied = false), 1500);
	};

	consumeLastHandleDragMoved = () => this.input.consumeLastHandleDragMoved();
	consumeLastLinkDragMoved = () => this.input.consumeLastLinkDragMoved();
	startHandleLinkDrag = (e: PointerEvent, g: CaptureGroup) => this.input.startHandleLinkDrag(e, g);
	moveHandleLinkDrag = (e: PointerEvent) => this.input.moveHandleLinkDrag(e);
	finishHandleLinkDrag = (e: PointerEvent) => this.input.finishHandleLinkDrag(e);
	startHandleDrag = (e: PointerEvent, g: CaptureGroup) => this.input.startHandleDrag(e, g);
	moveHandleDrag = (e: PointerEvent) => this.input.moveHandleDrag(e);
	finishHandleDrag = (e: PointerEvent) => this.input.finishHandleDrag(e);
	handleCanvasDblClick = (e: MouseEvent) => this.input.handleCanvasDblClick(e);
	handlePopoverDblClick = (e: MouseEvent, g: CaptureGroup) =>
		this.input.handlePopoverDblClick(e, g);
	handlePointerDown = (e: PointerEvent) => this.input.handlePointerDown(e);
	handlePointerMove = (e: PointerEvent) => this.input.handlePointerMove(e);
	finishPointer = (e: PointerEvent) => this.input.finishPointer(e);
	handleWheel = (e: WheelEvent) => this.cameraController.handleWheel(e);
	handlePaste = (e: ClipboardEvent) => this.mediaIngestion.handlePaste(e);
	handleDragOver = (e: DragEvent) => this.mediaIngestion.handleDragOver(e);
	handleDragLeave = (e: DragEvent) => this.mediaIngestion.handleDragLeave(e);
	handleDrop = (e: DragEvent) => this.mediaIngestion.handleDrop(e);
	handleKeyDown = (e: KeyboardEvent) => this.keyboard.handleKeyDown(e);
	handleKeyUp = (e: KeyboardEvent) => this.keyboard.handleKeyUp(e);
	handleWindowBlur = () => this.keyboard.handleWindowBlur();

	dispose = () => {
		this.disposed = true;
		this.imageDecoder.dispose();
		this.doc.disposeBitmaps();
		this.cameraController.dispose();
		this.ocr.abortAll();
		this.persistence.cancelPendingSave();
		if (this.announcementTimer !== null) {
			clearTimeout(this.announcementTimer);
			this.announcementTimer = null;
		}
	};
}
