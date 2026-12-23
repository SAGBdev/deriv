import { flushSync, untrack } from 'svelte';
import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
import { exportRegionToPng } from '#lib/canvas/export.ts';
import type { Rect } from '#lib/canvas/types.ts';
import { formatForLlm } from '#lib/ocr/latex.ts';
import { computeOcrStrokeWidth } from '#lib/ocr/preprocess.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';
import {
	browserOpenImageFilePicker,
	browserRunViewTransition,
	browserWriteClipboardText
} from './browser-env.ts';
import { CanvasCameraController } from './canvas-camera-controller.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasDraftCaptureController, type DraftCaptureOutcome } from './canvas-draft-capture.ts';
import { CanvasInputStateMachine } from './canvas-input-state-machine.ts';
import { CanvasKeyboardRouter } from './canvas-keyboard-router.ts';
import { CanvasMediaIngestion } from './canvas-media-ingestion.ts';
import { CanvasOcrRunner } from './canvas-ocr-runner.ts';
import { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
import { CanvasSelectionModes } from './canvas-selection-modes.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';
import {
	CanvasViewportAdapter,
	computeViewportTiledRect,
	fitImageSizeToViewport
} from './canvas-viewport-adapter.ts';
import type { CaptureChain } from './graph.ts';
import { renderWorkspaceCanvas } from './renderer.ts';
import type { StorageSlice } from './storage.ts';
import type {
	CanvasControllerHost,
	CanvasImage,
	CaptureGroup,
	CaptureLink,
	ChainFormat,
	WorkspaceMode
} from './types.ts';
import { ViewportImageDecoder } from './viewport-image-decoder.ts';

export type { CanvasControllerHost } from './types.ts';

export class CanvasController {
	private readonly ui = new CanvasUiState();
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
	private draftCaptureSettledHandler:
		| ((outcome: DraftCaptureOutcome, group: CaptureGroup | null, announceCancel: boolean) => void)
		| null = null;
	private copiedChainTimer: ReturnType<typeof setTimeout> | null = null;
	private copiedCaptureTimer: ReturnType<typeof setTimeout> | null = null;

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

	get penWidth() {
		return this.ui.penWidth;
	}
	get camera() {
		return this.ui.camera;
	}
	get spacePressed() {
		return this.ui.spacePressed;
	}
	get isPanning() {
		return this.ui.isPanning;
	}
	get selectedImageIds() {
		return this.ui.selectedImageIds;
	}
	get openChainId() {
		return this.ui.openChainId;
	}
	get zoomedChainId() {
		return this.ui.zoomedChainId;
	}
	get chainFormat() {
		return this.ui.chainFormat;
	}
	get copiedChainId() {
		return this.ui.copiedChainId;
	}
	get openCaptureSet() {
		return this.ui.openCaptureSet;
	}
	get zoomedCaptureId() {
		return this.ui.zoomedCaptureId;
	}
	get copiedCaptureId() {
		return this.ui.copiedCaptureId;
	}
	getImageBlob = (id: string): Blob | undefined => this.doc.getImageBlob(id);
	get transitioningCaptureId() {
		return this.ui.transitioningCaptureId;
	}
	get movingCaptureId() {
		return this.ui.movingCaptureId;
	}
	get linkingFromCaptureId() {
		return this.ui.linkingFromCaptureId;
	}
	get draftCaptureRect() {
		return this.ui.draftCaptureRect;
	}
	get isDragOver() {
		return this.ui.isDragOver;
	}
	get viewportWidth() {
		return this.ui.viewportWidth;
	}
	get viewportHeight() {
		return this.ui.viewportHeight;
	}

	get effectiveMode() {
		return this.ui.effectiveMode;
	}
	get selectedImageSet() {
		return this.ui.selectedImageSet;
	}
	get selectedCaptureSet() {
		return this.ui.selectedCaptureSet;
	}
	get hasSelection() {
		return this.ui.hasSelection;
	}
	get hasHoverTarget() {
		return this.ui.hasHoverTarget;
	}
	get zoomPercent() {
		return this.ui.zoomPercent;
	}
	get canZoomIn() {
		return this.ui.canZoomIn;
	}
	get canZoomOut() {
		return this.ui.canZoomOut;
	}

	constructor(host: CanvasControllerHost) {
		this.host = host;
		this.persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: this.ui.camera,
				strokes: this.doc.strokes,
				images: this.doc.images,
				getImageBlob: this.doc.getImageBlob,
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
					images,
					this.doc.getImageBlob
				),
			onCaptureSettled: (captureId) => {
				this.ui.openCapture(captureId);
				this.scheduleRender();
				this.persistence.schedulePersist('captures');
			},
			onPersistCaptures: () => this.persistence.schedulePersist('captures')
		});
		this.imageDecoder = new ViewportImageDecoder({
			getImageBlob: this.doc.getImageBlob,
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
					this.ui.camera,
					m.viewportWidth,
					m.viewportHeight
				);
				const now = performance.now();
				this.draftCapture.pruneExpiredShrinkAnims(now);
				const pointerOverlay = this.input.getRenderOverlayState();
				return renderWorkspaceCanvas(ctx, canvas, {
					camera: this.ui.camera,
					dpr: m.dpr,
					viewportWidth: m.viewportWidth,
					viewportHeight: m.viewportHeight,
					resolvedTheme: this.host.getResolvedTheme(),
					strokes: this.doc.strokes,
					images: this.doc.images,
					selectedImageSet: this.ui.selectedImageSet,
					hoveredImageId: this.ui.hoveredImageId,
					captureGroups: this.doc.captureGroups,
					selectedCaptureSet: this.ui.selectedCaptureSet,
					openCaptureSet: this.ui.openCaptureSet,
					hoveredCaptureId: this.ui.hoveredCaptureId,
					links: this.doc.links,
					chains: this.doc.chains,
					selectedLinkId: this.ui.selectedLinkId,
					hoveredLinkId: this.ui.hoveredLinkId,
					baseSceneVersion: this.doc.baseSceneVersion,
					activeStroke: pointerOverlay.activeStroke,
					linkDrag: pointerOverlay.linkDrag,
					draggedStrokeOffset: pointerOverlay.draggedStrokeOffset,
					draggedImageOffset: pointerOverlay.draggedImageOffset,
					shrinkAnims: this.draftCapture.getShrinkAnims(),
					selectionRect: pointerOverlay.selectionRect ?? this.ui.draftCaptureRect,
					now
				});
			},
			onViewportResize: (w, h) => {
				this.ui.setViewportSize(w, h);
				untrack(() => {
					this.imageDecoder.syncViewport(this.doc.images, this.ui.camera, w, h);
				});
			}
		});
		this.cameraController = new CanvasCameraController({
			doc: this.doc,
			state: this.ui,
			viewport: this.viewport,
			persistence: this.persistence,
			announce: this.announce
		});
		this.draftCapture = new CanvasDraftCaptureController({
			doc: this.doc,
			state: this.ui,
			viewport: this.viewport,
			persistence: this.persistence,
			host: this.host,
			runCaptureGroup: (g) => this.ocr.runCaptureGroup(g),
			exitMoveMode: (announceExit = true) => this.selectionModes.exitMoveMode(announceExit),
			cancelLinkPicker: (announceCancel = true) =>
				this.selectionModes.cancelLinkPicker(announceCancel),
			announce: this.announce,
			onDraftCaptureSettled: (outcome, group, announceCancel) => {
				this.draftCaptureSettledHandler?.(outcome, group, announceCancel);
			}
		});
		this.selectionModes = new CanvasSelectionModes({
			doc: this.doc,
			state: this.ui,
			viewport: this.viewport,
			persistence: this.persistence,
			announce: this.announce
		});
		this.mediaIngestion = new CanvasMediaIngestion({
			doc: this.doc,
			state: this.ui,
			viewport: this.viewport,
			addCanvasImage: (b, a) => this.addCanvasImage(b, a),
			pasteCopiedCaptures: () => this.pasteCopiedCaptures()
		});
		this.input = new CanvasInputStateMachine({
			doc: this.doc,
			state: this.ui,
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
			state: this.ui,
			viewport: this.viewport,
			host: this.host,
			camera: {
				panBy: this.cameraController.panBy,
				zoomIn: this.cameraController.zoomIn,
				zoomOut: this.cameraController.zoomOut,
				resetView: this.cameraController.resetView,
				fitAllContent: this.cameraController.fitAllContent
			},
			draftCapture: {
				captureSelectedOrStartDraft: () => {
					this.draftCapture.captureSelectedOrStartDraft();
				},
				nudgeDraftCapture: this.draftCapture.nudgeDraftCapture,
				resizeDraftCapture: this.draftCapture.resizeDraftCapture,
				commitDraftCapture: () => {
					this.draftCapture.commitDraftCapture();
				},
				cancelDraftCapture: this.draftCapture.cancelDraftCapture
			},
			selection: {
				setMode: this.setMode,
				nudgeCapture: this.nudgeCapture,
				exitMoveMode: this.selectionModes.exitMoveMode,
				cancelLinkPicker: this.selectionModes.cancelLinkPicker,
				handleEscapeOverlayOrSelection: () => this.selectionModes.handleEscapeOverlayOrSelection()
			},
			document: {
				undo: this.undo,
				redo: this.redo,
				deleteSelectedCaptureGroups: this.deleteSelectedCaptureGroups
			},
			input: {
				cancelActiveGesture: () => this.input.cancelActiveGesture()
			}
		});
	}

	announce = (message: string) => {
		this.ui.setStatusAnnouncement(message);
		announcePolite(message);
		if (this.announcementTimer !== null) clearTimeout(this.announcementTimer);
		this.announcementTimer = setTimeout(() => {
			this.announcementTimer = null;
			this.ui.clearStatusAnnouncementIf(message);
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
					this.ui.setCamera(restored.camera);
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
		if (nextMode !== 'capture' && this.ui.draftCaptureRect !== null) {
			this.draftCapture.cancelDraftCapture(false);
		}
		this.ui.setMode(nextMode);
	};
	setPenWidth = (width: number) => {
		if (this.ui.draftCaptureRect !== null) {
			this.draftCapture.cancelDraftCapture(false);
		}
		this.ui.setPenWidth(width);
	};
	createCaptureFromRect = (rect: Rect) => this.draftCapture.createCaptureFromRect(rect);
	captureSelectedOrStartDraft = () => this.draftCapture.captureSelectedOrStartDraft();
	nudgeDraftCapture = (dx: number, dy: number) => this.draftCapture.nudgeDraftCapture(dx, dy);
	resizeDraftCapture = (dw: number, dh: number) => this.draftCapture.resizeDraftCapture(dw, dh);
	commitDraftCapture = () => this.draftCapture.commitDraftCapture();
	cancelDraftCapture = (announceCancel = true) =>
		this.draftCapture.cancelDraftCapture(announceCancel);
	setDraftCaptureSettledHandler = (
		handler:
			| ((
					outcome: DraftCaptureOutcome,
					group: CaptureGroup | null,
					announceCancel: boolean
			  ) => void)
			| null
	) => {
		this.draftCaptureSettledHandler = handler;
	};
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
		const res = this.doc.nudgeCapture(id, dx / this.ui.camera.zoom, dy / this.ui.camera.zoom);
		if (!res.moved) return;
		this.scheduleRender();
		this.persistence.applyDocumentChange({
			dirtyStrokeIds: res.movedStrokeIds,
			slices: ['captures']
		});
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
	setChainFormat = (format: ChainFormat) => this.ui.setChainFormat(format);
	copyChainOutput = async (chain: CaptureChain) => {
		const output = this.doc.composeChainText(chain, this.ui.chainFormat);
		if (!output.trim()) return;
		await (this.host.writeClipboardText ?? browserWriteClipboardText)(output);
		if (this.disposed) return;
		announcePolite('Copied joined group output to clipboard.');
		this.ui.setCopiedChainId(chain.id);
		if (this.copiedChainTimer !== null) clearTimeout(this.copiedChainTimer);
		this.copiedChainTimer = setTimeout(() => {
			this.copiedChainTimer = null;
			this.ui.clearCopiedChainIdIf(chain.id);
		}, 1500);
	};

	toggleCapturePopover = (id: string) => {
		this.selectionModes.clearHiddenCaptureIds();
		if (!this.captureGroups.some((g) => g.id === id)) return;
		this.ui.toggleCapturePopover(id);
		this.scheduleRender();
	};
	toggleCaptureZoom = (id: string) => {
		if (!this.captureGroups.some((g) => g.id === id)) return;
		(this.host.runViewTransition ?? browserRunViewTransition)(
			() => {
				this.ui.toggleCaptureZoom(id);
				this.scheduleRender();
			},
			() => this.ui.setTransitioningCaptureId(id),
			() => this.ui.clearTransitioningCaptureIdIf(id)
		);
	};
	rerunCaptureGroup = (group: CaptureGroup) => this.ocr.rerunCaptureGroup(group);
	setCaptureModelOverride = (group: CaptureGroup, override: OcrModelSelection | null) =>
		this.ocr.setCaptureModelOverride(group, override);

	deleteSelectedCaptureGroups = () => {
		if (!this.ui.hasSelection) return;
		if (
			this.ui.selectedLinkId &&
			this.ui.selectedCaptureIds.length === 0 &&
			this.ui.selectedImageIds.length === 0
		) {
			this.deleteLink(this.ui.selectedLinkId);
			return;
		}
		const result = this.doc.deleteSelection({
			selectedCaptureIds: this.ui.selectedCaptureIds,
			selectedImageSet: this.ui.selectedImageSet,
			selectedLinkId: this.ui.selectedLinkId
		});
		if (!result) return;
		for (const id of Object.keys(result.deletedCaptureIds)) {
			this.ocr.abortCapture(id);
			this.draftCapture.clearShrinkAnim(id);
		}
		this.ui.clearSelection();
		this.selectionModes.pruneActiveModes();
		this.scheduleRender();
		const slices: StorageSlice[] = [];
		if (result.deletedCapturesCount > 0) slices.push('captures');
		if (result.linksChanged) slices.push('links');
		this.persistence.applyDocumentChange({
			deletedStrokeIds: result.removedStrokeIds,
			deletedImageIds: result.removedImageIds,
			slices
		});
	};
	deleteCaptureGroup = (id: string) => {
		this.ocr.abortCapture(id);
		this.draftCapture.clearShrinkAnim(id);
		this.ui.removeCaptureFromSelection(id);
		const { linksChanged } = this.doc.deleteCaptureGroup(id);
		this.selectionModes.pruneActiveModes();
		this.scheduleRender();
		this.persistence.applyDocumentChange({
			slices: linksChanged ? ['captures', 'links'] : ['captures']
		});
	};

	private pasteCopiedCaptures() {
		const bounds = this.doc.getCopiedCaptureBounds();
		if (!bounds) return;
		const targetRect = computeViewportTiledRect(
			{ width: bounds.width, height: bounds.height },
			this.viewport.getStageSize(),
			this.ui.camera,
			this.doc.getPlacementObstacleRects()
		);
		const pasted = this.doc.pasteCopiedCaptures(targetRect);
		if (!pasted) return;
		this.ui.setSelection({
			selectedCaptureIds: pasted.captureGroups.map((g) => g.id),
			selectedImageIds: pasted.images.map((i) => i.id),
			selectedLinkId: null
		});
		this.scheduleRender();
		const slices: StorageSlice[] = [];
		if (pasted.captureGroups.length > 0) slices.push('captures');
		if (pasted.links.length > 0) slices.push('links');
		this.persistence.applyDocumentChange({
			dirtyStrokeIds: pasted.strokes.map((s) => s.id),
			dirtyImageIds: pasted.images.map((i) => i.id),
			slices
		});
	}
	private placeCanvasImage(
		canvas: HTMLCanvasElement,
		sourceBlob?: Blob,
		anchorWorld?: { x: number; y: number }
	) {
		const stageSize = this.viewport.getStageSize();
		const rect = computeViewportTiledRect(
			fitImageSizeToViewport(
				{ width: canvas.width, height: canvas.height },
				stageSize,
				this.ui.camera
			),
			stageSize,
			this.ui.camera,
			this.doc.getPlacementObstacleRects(),
			anchorWorld
		);
		const image = this.doc.placeCanvasImage(canvas, rect, sourceBlob);
		this.ui.selectSingleImage(image.id);
		this.scheduleRender();
		const generation = this.clearGeneration;
		this.persistence.compressImageInBackground(canvas, sourceBlob, (blob) => {
			if (this.disposed || this.clearGeneration !== generation) return;
			if (this.doc.setImageBlobIfReferenced(image.id, blob) === 'live') {
				this.persistence.applyDocumentChange({ dirtyImageIds: [image.id] });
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
			selectedCaptureIds: this.ui.selectedCaptureIds,
			selectedImageIds: this.ui.selectedImageIds,
			selectedLinkId: this.ui.selectedLinkId
		});
		if (!result) return;
		this.ui.setSelection(result.prunedSelection);
		this.selectionModes.pruneActiveModes();
		this.scheduleRender();
		this.persistence.applyDocumentChange({
			dirtyStrokeIds: result.strokeDiff.changedIds,
			deletedStrokeIds: result.strokeDiff.removedIds,
			dirtyImageIds: result.imageDiff.changedIds,
			deletedImageIds: result.imageDiff.removedIds,
			slices: ['strokes', 'images', 'captures', 'links']
		});
	}
	undo = () => this.restoreHistory('undo');
	redo = () => this.restoreHistory('redo');
	private clearCopyTimers() {
		if (this.copiedChainTimer !== null) {
			clearTimeout(this.copiedChainTimer);
			this.copiedChainTimer = null;
		}
		if (this.copiedCaptureTimer !== null) {
			clearTimeout(this.copiedCaptureTimer);
			this.copiedCaptureTimer = null;
		}
	}
	clearCanvas = () => {
		if (!this.hasContent) return;
		this.doc.pushUndoSnapshot();
		const { removedStrokeIds, removedImageIds } = this.doc.clearDocument(false);
		this.ocr.abortAll();
		this.input.resetTransientState();
		this.draftCapture.resetTransientState();
		this.cameraController.dispose();
		this.clearCopyTimers();
		this.selectionModes.clearHiddenCaptureIds();
		this.ui.resetTransientUiState();
		this.scheduleRender();
		this.persistence.applyDocumentChange({
			deletedStrokeIds: removedStrokeIds,
			deletedImageIds: removedImageIds,
			slices: ['strokes', 'images', 'captures', 'links']
		});
	};
	clearAllData = async () => {
		this.clearGeneration += 1;
		this.imageDecoder.reset();
		this.ocr.abortAll();
		this.doc.clearDocument(true);
		this.input.resetTransientState();
		this.draftCapture.resetTransientState();
		this.cameraController.dispose();
		this.clearCopyTimers();
		this.selectionModes.clearHiddenCaptureIds();
		this.ui.resetTransientUiState();
		this.ui.resetCamera();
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
		await (this.host.writeClipboardText ?? browserWriteClipboardText)(formatForLlm(group.latex));
		if (this.disposed) return;
		announcePolite('Copied LaTeX for LLM to clipboard.');
		this.ui.setCopiedCaptureId(group.id);
		if (this.copiedCaptureTimer !== null) clearTimeout(this.copiedCaptureTimer);
		this.copiedCaptureTimer = setTimeout(() => {
			this.copiedCaptureTimer = null;
			this.ui.clearCopiedCaptureIdIf(group.id);
		}, 1500);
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
		this.clearCopyTimers();
		if (this.announcementTimer !== null) {
			clearTimeout(this.announcementTimer);
			this.announcementTimer = null;
		}
	};
}
