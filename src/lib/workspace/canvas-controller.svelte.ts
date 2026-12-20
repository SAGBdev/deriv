import { flushSync } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
import type { Camera, CanvasMode, Rect } from '#lib/canvas/types.ts';
import { formatForLlm } from '#lib/ocr/latex.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import {
	CanvasInputStateMachine,
	MAX_CAMERA_ZOOM,
	MIN_CAMERA_ZOOM
} from './canvas-input-state-machine.ts';
import { CanvasOcrRunner } from './canvas-ocr-runner.ts';
import { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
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
	ChainFormat
} from './types.ts';
import { PEN_SIZES } from './types.ts';

export type { CanvasControllerHost } from './types.ts';

export class CanvasController {
	mode = $state<CanvasMode>('write');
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
	private readonly input: CanvasInputStateMachine;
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

	readonly effectiveMode = $derived<CanvasMode>(this.ctrlPressed ? 'select' : this.mode);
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
			onCaptureSettled: () => {
				this.scheduleRender();
				this.persistence.schedulePersist('captures');
			},
			onPersistCaptures: () => this.persistence.schedulePersist('captures')
		});
		this.viewport = new CanvasViewportAdapter({
			renderFrame: (ctx, canvas, m) =>
				renderWorkspaceCanvas(ctx, canvas, {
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
					...this.input.getRenderOverlayState()
				}),
			onViewportResize: (w, h) => {
				this.viewportWidth = w;
				this.viewportHeight = h;
			}
		});
		this.input = new CanvasInputStateMachine({
			doc: this.doc,
			state: this,
			viewport: this.viewport,
			persistence: this.persistence,
			host: this.host,
			runCaptureGroup: (g) => this.ocr.runCaptureGroup(g),
			nudgeCapture: this.nudgeCapture,
			toggleCapturePopover: this.toggleCapturePopover,
			undo: this.undo,
			redo: this.redo,
			pasteCopiedCaptures: () => this.pasteCopiedCaptures(),
			addCanvasImage: (b, a) => this.addCanvasImage(b, a),
			deleteSelectedCaptureGroups: this.deleteSelectedCaptureGroups,
			announce: this.announce,
			flushSync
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
		return this.viewport.attachCanvas(node, {
			onAttach: () => {
				void this.persistence.loadHydratedState().then((restored) => {
					if (cancelled || !restored || this.hasContent) return;
					this.doc.applyRestoredState(restored);
					this.camera = restored.camera;
					this.scheduleRender();
				});
			},
			onDetach: () => {
				cancelled = true;
				this.persistence.cancelPendingSave();
			}
		});
	};

	setMode = (nextMode: CanvasMode) => {
		if (nextMode !== 'capture' && this.draftCaptureRect !== null) {
			this.input.cancelDraftCapture(false);
		}
		this.mode = nextMode;
	};
	setPenWidth = (width: number) => {
		if (this.draftCaptureRect !== null) {
			this.input.cancelDraftCapture(false);
		}
		this.penWidth = width;
		this.mode = 'write';
	};
	createCaptureFromRect = (rect: Rect) => this.input.createCaptureFromRect(rect);
	captureSelectedOrStartDraft = () => this.input.captureSelectedOrStartDraft();
	nudgeDraftCapture = (dx: number, dy: number) => this.input.nudgeDraftCapture(dx, dy);
	resizeDraftCapture = (dw: number, dh: number) => this.input.resizeDraftCapture(dw, dh);
	commitDraftCapture = () => this.input.commitDraftCapture();
	cancelDraftCapture = (announceCancel = true) => this.input.cancelDraftCapture(announceCancel);
	selectCapture = (id: string) => this.input.selectCapture(id);
	updateCaptureLatex = (id: string, latex: string) => {
		if (this.doc.updateCaptureLatex(id, latex)) this.persistence.schedulePersist('captures');
	};
	updateCaptureComment = (id: string, comment: string) => {
		if (this.doc.updateCaptureComment(id, comment)) this.persistence.schedulePersist('captures');
	};
	toggleMoveMode = (id: string) => this.input.toggleMoveMode(id);
	exitMoveMode = (announceExit = true) => this.input.exitMoveMode(announceExit);
	nudgeCapture = (id: string, dx: number, dy: number) => {
		const res = this.doc.nudgeCapture(id, dx / this.camera.zoom, dy / this.camera.zoom);
		if (!res.moved) return;
		this.scheduleRender();
		this.persistence.persistNudge(res.movedStrokeIds);
	};

	toggleLinkPicker = (fromId: string) => this.input.toggleLinkPicker(fromId);
	cancelLinkPicker = (announceCancel = true) => this.input.cancelLinkPicker(announceCancel);
	getEligibleLinkTargets = (fromId: string) => this.doc.getEligibleLinkTargets(fromId);
	completeLinkSelection = (toId: string) => this.input.completeLinkSelection(toId);
	canCreateLink = (fromId: string, toId: string) => this.doc.canCreateLink(fromId, toId);
	createLink = (fromId: string, toId: string, label = '') =>
		this.input.createLink(fromId, toId, label);
	deleteLink = (linkId: string) => this.input.deleteLink(linkId);
	unlinkCapture = (captureId: string) => this.input.unlinkCapture(captureId);

	toggleChainPopover = (chainId: string) => this.input.toggleChainPopover(chainId);
	closeChainPopover = () => this.input.closeChainPopover();
	toggleChainZoom = (chainId: string) => this.input.toggleChainZoom(chainId);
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
		this.input.clearHiddenCaptureIds();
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
			this.input.clearShrinkAnim(id);
		}
		this.selectedCaptureIds = [];
		this.selectedImageIds = [];
		this.selectedLinkId = null;
		this.input.pruneActiveModes();
		this.scheduleRender();
		this.persistence.persistDeleteSelection(result);
	};
	deleteCaptureGroup = (id: string) => {
		this.ocr.abortCapture(id);
		this.input.clearShrinkAnim(id);
		this.selectedCaptureIds = this.selectedCaptureIds.filter((s) => s !== id);
		const { linksChanged } = this.doc.deleteCaptureGroup(id);
		this.input.pruneActiveModes();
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
		this.input.pruneActiveModes();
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
		this.input.clearUiSelectionState();
		this.scheduleRender();
		this.persistence.persistClearDocument(removedStrokeIds, removedImageIds);
	};
	clearAllData = async () => {
		this.clearGeneration += 1;
		this.ocr.abortAll();
		this.doc.clearDocument(true);
		this.input.resetTransientState();
		this.input.clearUiSelectionState();
		this.camera = { x: 0, y: 0, zoom: 1 };
		this.scheduleRender();
		await this.persistence.clearAllAndDeleteDatabase();
	};

	panBy = (dx: number, dy: number) => this.input.panBy(dx, dy);
	zoomIn = () => this.input.zoomIn();
	zoomOut = () => this.input.zoomOut();
	resetView = () => this.input.resetView();
	fitAllContent = () => this.input.fitAllContent();
	focusCapture = (id: string) => this.input.focusCapture(id);
	focusChain = (chainId: string) => this.input.focusChain(chainId);
	closePopover = (id?: string) => this.input.closePopover(id);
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
	handleWheel = (e: WheelEvent) => this.input.handleWheel(e);
	handlePaste = (e: ClipboardEvent) => this.input.handlePaste(e);
	handleDragOver = (e: DragEvent) => this.input.handleDragOver(e);
	handleDragLeave = (e: DragEvent) => this.input.handleDragLeave(e);
	handleDrop = (e: DragEvent) => this.input.handleDrop(e);
	handleKeyDown = (e: KeyboardEvent) => this.input.handleKeyDown(e);
	handleKeyUp = (e: KeyboardEvent) => this.input.handleKeyUp(e);
	handleWindowBlur = () => this.input.handleWindowBlur();

	dispose = () => {
		this.disposed = true;
		this.input.dispose();
		this.ocr.abortAll();
		this.persistence.cancelPendingSave();
		if (this.announcementTimer !== null) {
			clearTimeout(this.announcementTimer);
			this.announcementTimer = null;
		}
	};
}
