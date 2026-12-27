import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
import { computeOcrStrokeWidth, exportRegionToPng } from '#lib/canvas/export.ts';
import { formatAllForLlm, formatForLlm } from '#lib/latex/format.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';
import { browserOpenImageFilePicker, browserWriteClipboardText } from './browser-env.ts';
import * as cameraActions from './canvas-camera-controller.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasDraftCaptureController, type DraftCaptureOutcome } from './canvas-draft-capture.ts';
import { CanvasInputStateMachine } from './canvas-input-state-machine.ts';
import * as keyboardRouter from './canvas-keyboard-router.ts';
import * as mediaIngestion from './canvas-media-ingestion.ts';
import { CanvasOcrRunner } from './canvas-ocr-runner.ts';
import { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
import * as selectionModes from './canvas-selection-modes.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';
import { CanvasViewportAdapter } from './canvas-viewport-adapter.ts';
import { WorkspaceRenderer } from './renderer.ts';
import type { CanvasControllerHost, CanvasImage, CaptureGroup, WorkspaceMode } from './types.ts';
import { ViewportImageDecoder } from './viewport-image-decoder.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

export type { CanvasControllerHost } from './types.ts';

export class CanvasController {
	private readonly ui = new CanvasUiState();
	private readonly doc = new CanvasDocumentState();
	private readonly persistence: CanvasPersistenceManager;
	private readonly ocr: CanvasOcrRunner;
	private readonly viewport: CanvasViewportAdapter;
	private readonly runtime: WorkspaceRuntime;
	private readonly zoomTimer: cameraActions.CameraZoomTimer = { id: null };
	private readonly draftCapture: CanvasDraftCaptureController;
	private readonly mediaRuntime: mediaIngestion.MediaIngestionRuntime;
	private readonly input: CanvasInputStateMachine;
	private readonly keyboardRuntime: keyboardRouter.KeyboardRouterRuntime;
	private readonly imageDecoder: ViewportImageDecoder;
	private readonly renderer = new WorkspaceRenderer();
	private readonly host: CanvasControllerHost;
	private disposed = false;
	private clearGeneration = 0;
	private draftCaptureSettledHandler:
		| ((outcome: DraftCaptureOutcome, group: CaptureGroup | null, announceCancel: boolean) => void)
		| null = null;
	private copyTimer: ReturnType<typeof setTimeout> | null = null;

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
	get captureGroups() {
		return this.doc.captureGroups;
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
	get selectedImageSet(): ReadonlySet<string> {
		return this.ui.selectedImageSet;
	}
	get openCaptureSet(): ReadonlySet<string> {
		return this.ui.openCaptureSet;
	}
	get copiedCaptureId() {
		return this.ui.copiedCaptureId;
	}
	get movingCaptureId() {
		return this.ui.movingCaptureId;
	}
	get movingImageId() {
		return this.ui.movingImageId;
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
	get selectedCaptureSet(): ReadonlySet<string> {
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
				strokesVersion: this.doc.strokesVersion,
				images: this.doc.images,
				captureGroups: this.doc.captureGroups
			}),
			onSaveError: () => {
				if (!this.disposed) {
					this.host.notify?.('Could not save canvas changes to browser storage.', 'error');
				}
			},
			onImageSaveError: () => {
				if (!this.disposed) {
					this.host.notify?.(
						'Could not save screenshot — browser storage limit (10 MB) may be full.',
						'error'
					);
				}
			}
		});
		this.ocr = new CanvasOcrRunner({
			recognizeWithModel: (i, o, opts) => this.host.recognizeWithModel(i, o, opts),
			getModelLabel: (o) => this.host.getModelLabel(o),
			getStrokes: () => this.doc.strokes,
			getImages: () => this.doc.images,
			startCaptureOcr: (id, modelLabel) => this.doc.startCaptureOcr(id, modelLabel),
			setCaptureOcrProgress: (id, progress) => this.doc.setCaptureOcrProgress(id, progress),
			completeCaptureOcr: (id, result) => this.doc.completeCaptureOcr(id, result),
			failCaptureOcr: (id, errorMessage) => this.doc.failCaptureOcr(id, errorMessage),
			setCaptureModelOverride: (id, override) => this.doc.setCaptureModelOverride(id, override),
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
				this.persistence.schedulePersist();
			},
			onPersistCaptures: () => this.persistence.schedulePersist()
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
				return this.renderer.render(ctx, canvas, {
					viewport: {
						camera: this.ui.camera,
						dpr: m.dpr,
						viewportWidth: m.viewportWidth,
						viewportHeight: m.viewportHeight,
						resolvedTheme: this.host.getResolvedTheme()
					},
					scene: {
						strokes: this.doc.strokes,
						images: this.doc.images,
						captureGroups: this.doc.captureGroups,
						baseSceneVersion: this.doc.baseSceneVersion
					},
					selection: {
						selectedImageSet: this.ui.selectedImageSet,
						hoveredImageId: this.ui.hoveredImageId,
						selectedCaptureSet: this.ui.selectedCaptureSet,
						openCaptureSet: this.ui.openCaptureSet,
						hoveredCaptureId: this.ui.hoveredCaptureId
					},
					overlays: {
						activeStroke: pointerOverlay.activeStroke,
						draggedStrokeOffset: pointerOverlay.draggedStrokeOffset,
						draggedImageOffset: pointerOverlay.draggedImageOffset,
						shrinkAnims: this.draftCapture.getShrinkAnims(),
						selectionRect: pointerOverlay.selectionRect ?? this.ui.draftCaptureRect,
						now
					}
				});
			},
			onViewportResize: (w, h) => {
				this.ui.setViewportSize(w, h);
				untrack(() => {
					this.imageDecoder.syncViewport(this.doc.images, this.ui.camera, w, h);
				});
			}
		});
		this.runtime = {
			doc: this.doc,
			state: this.ui,
			viewport: this.viewport,
			persistence: this.persistence,
			host: this.host,
			announce: (message) => this.announce(message)
		};
		this.draftCapture = new CanvasDraftCaptureController({
			...this.runtime,
			runCaptureGroup: (g) => this.ocr.runCaptureGroup(g),
			exitMoveMode: (announceExit = true) =>
				selectionModes.exitMoveMode(this.runtime, announceExit),
			onDraftCaptureSettled: (outcome, group, announceCancel) => {
				this.draftCaptureSettledHandler?.(outcome, group, announceCancel);
			}
		});
		this.mediaRuntime = {
			...this.runtime,
			persistence: this.persistence,
			decodeImage: mediaIngestion.decodeImage,
			compressImageInBackground: mediaIngestion.compressImageInBackground,
			isDisposed: () => this.disposed,
			getClearGeneration: () => this.clearGeneration
		};
		this.input = new CanvasInputStateMachine({
			...this.runtime,
			createCaptureFromRect: (rect, options) =>
				this.draftCapture.createCaptureFromRect(rect, options),
			toggleCapturePopover: this.toggleCapturePopover
		});
		this.keyboardRuntime = {
			...this.runtime,
			camera: {
				panBy: this.panBy,
				zoomIn: this.zoomIn,
				zoomOut: this.zoomOut,
				resetView: this.resetView,
				fitAllContent: this.fitAllContent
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
				nudgeImage: this.nudgeImage,
				exitMoveMode: this.exitMoveMode,
				handleEscapeOverlayOrSelection: (options) =>
					selectionModes.handleEscapeOverlayOrSelection(this.runtime, options)
			},
			document: {
				undo: this.undo,
				redo: this.redo,
				deleteSelectedCaptureGroups: this.deleteSelectedCaptureGroups
			},
			input: {
				cancelActiveGesture: () => this.input.cancelActiveGesture(),
				hasActiveGesture: () => this.input.hasActiveGesture()
			}
		};
	}

	announce = (message: string) => {
		announcePolite(message);
	};
	scheduleRender = () => this.viewport.scheduleRender();
	attachCanvas = (node: HTMLCanvasElement) => {
		let cancelled = false;
		const generation = this.clearGeneration;
		const onPageHide = () => this.persistence.flush();
		return this.viewport.attachCanvas(node, {
			onAttach: () => {
				if (typeof window !== 'undefined') {
					window.addEventListener('pagehide', onPageHide);
				}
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
					this.persistence.markStrokesPersisted();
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
				if (typeof window !== 'undefined') {
					window.removeEventListener('pagehide', onPageHide);
				}
				this.renderer.reset();
				this.imageDecoder.reset();
				this.persistence.flush();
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
	selectCapture = (id: string) => selectionModes.selectCapture(this.runtime, id);
	selectImage = (id: string) => selectionModes.selectImage(this.runtime, id);
	updateCaptureLatex = (id: string, latex: string) => {
		if (this.doc.updateCaptureLatex(id, latex)) this.persistence.schedulePersist();
	};
	toggleMoveMode = (id: string) => {
		if (this.input.consumeLastHandleDragMoved()) return;
		selectionModes.toggleMoveMode(this.runtime, id);
	};
	toggleImageMoveMode = (id: string) => {
		if (this.input.consumeLastHandleDragMoved()) return;
		selectionModes.toggleImageMoveMode(this.runtime, id);
	};
	exitMoveMode = (announceExit = true) => selectionModes.exitMoveMode(this.runtime, announceExit);
	nudgeCapture = (id: string, dx: number, dy: number) => {
		const res = this.doc.nudgeCapture(id, dx / this.ui.camera.zoom, dy / this.ui.camera.zoom);
		if (!res.moved) return;
		this.scheduleRender();
		this.persistence.schedulePersist();
	};
	nudgeImage = (id: string, dx: number, dy: number) => {
		const res = this.doc.nudgeImage(id, dx / this.ui.camera.zoom, dy / this.ui.camera.zoom);
		if (!res.moved) return;
		this.scheduleRender();
		this.persistence.schedulePersist();
	};

	private clearCopyTimer() {
		if (this.copyTimer !== null) {
			clearTimeout(this.copyTimer);
			this.copyTimer = null;
		}
	}

	copyForLlm = async (group: CaptureGroup) => {
		const text = group.latex.trim() ? formatForLlm(group.latex) : '';
		if (!text.trim()) return;
		try {
			await (this.host.writeClipboardText ?? browserWriteClipboardText)(text);
		} catch {
			if (!this.disposed) {
				this.announce('Could not copy to clipboard.');
			}
			return;
		}
		if (this.disposed) return;
		announcePolite('Copied LaTeX for LLM to clipboard.');
		this.ui.setCopiedCaptureId(group.id);
		this.clearCopyTimer();
		this.copyTimer = setTimeout(() => {
			this.copyTimer = null;
			this.ui.clearCopiedCaptureIdIf(group.id);
		}, 1500);
	};

	reorderCapture = (captureId: string, direction: 'up' | 'down'): boolean => {
		const moved = this.doc.reorderCapture(captureId, direction, this.ui.openCaptureSet);
		if (!moved) return false;
		this.scheduleRender();
		this.persistence.schedulePersist();
		const openCaptures = this.doc.captureGroups.filter((g) => this.ui.openCaptureSet.has(g.id));
		const newIndex = openCaptures.findIndex((g) => g.id === captureId);
		if (newIndex !== -1) {
			this.announce(
				`Moved capture ${direction} to position ${newIndex + 1} of ${openCaptures.length}.`
			);
		}
		return true;
	};

	copyAllForLlm = async (): Promise<boolean> => {
		const readyLatex = this.doc.captureGroups
			.filter(
				(g) =>
					this.ui.openCaptureSet.has(g.id) &&
					!g.isRecognizing &&
					!g.ocrError &&
					g.latex.trim().length > 0
			)
			.map((g) => g.latex);
		const text = formatAllForLlm(readyLatex);
		if (!text) return false;
		try {
			await (this.host.writeClipboardText ?? browserWriteClipboardText)(text);
		} catch {
			if (!this.disposed) {
				this.announce('Could not copy to clipboard.');
			}
			return false;
		}
		if (this.disposed) return false;
		this.announce('Copied all LaTeX for LLM to clipboard.');
		return true;
	};

	toggleCapturePopover = (id: string) => {
		if (!this.captureGroups.some((g) => g.id === id)) return;
		this.ui.toggleCapturePopover(id);
		this.scheduleRender();
	};
	rerunCaptureGroup = (group: CaptureGroup) => this.ocr.rerunCaptureGroup(group);
	setCaptureModelOverride = (group: CaptureGroup, override: OcrModelSelection | null) =>
		this.ocr.setCaptureModelOverride(group, override);

	deleteSelectedCaptureGroups = () => {
		if (!this.ui.hasSelection) return;
		const result = this.doc.deleteSelection({
			selectedCaptureIds: this.ui.selectedCaptureIds,
			selectedImageSet: this.ui.selectedImageSet
		});
		if (!result) return;
		for (const id of Object.keys(result.deletedCaptureIds)) {
			this.ocr.abortCapture(id);
			this.draftCapture.clearShrinkAnim(id);
		}
		this.ui.clearSelection();
		selectionModes.pruneActiveModes(this.runtime);
		this.scheduleRender();
		if (result.removedImageIds.length > 0) {
			this.persistence.removeImages(result.removedImageIds);
		}
		this.persistence.schedulePersist();
	};
	deleteCaptureGroup = (id: string) => {
		if (!this.doc.deleteCaptureGroup(id)) return;
		this.ocr.abortCapture(id);
		this.draftCapture.clearShrinkAnim(id);
		this.ui.removeCaptureFromSelection(id);
		selectionModes.pruneActiveModes(this.runtime);
		this.scheduleRender();
		this.persistence.schedulePersist();
	};
	deleteImage = (id: string) => {
		const result = this.doc.deleteSelection({
			selectedCaptureIds: [],
			selectedImageSet: new SvelteSet([id])
		});
		if (!result) return;
		for (const captureId of Object.keys(result.deletedCaptureIds)) {
			this.ocr.abortCapture(captureId);
			this.draftCapture.clearShrinkAnim(captureId);
			this.ui.removeCaptureFromSelection(captureId);
		}
		this.ui.removeImageFromSelection(id);
		selectionModes.pruneActiveModes(this.runtime);
		this.scheduleRender();
		if (result.removedImageIds.length > 0) {
			this.persistence.removeImages(result.removedImageIds);
		}
		this.persistence.schedulePersist();
	};

	importImageBlob = async (sourceBlob: Blob) =>
		mediaIngestion.addCanvasImage(this.mediaRuntime, sourceBlob);
	importImageCanvas = (canvas: HTMLCanvasElement) =>
		mediaIngestion.placeCanvasImage(this.mediaRuntime, canvas);
	openScreenshotPicker = () =>
		(this.host.openImageFilePicker ?? browserOpenImageFilePicker)((file) => {
			void mediaIngestion.addCanvasImage(this.mediaRuntime, file);
		});
	openCameraPicker = () =>
		(this.host.openImageFilePicker ?? browserOpenImageFilePicker)(
			(file) => {
				void mediaIngestion.addCanvasImage(this.mediaRuntime, file);
			},
			{ capture: 'environment' }
		);

	private restoreHistory(dir: 'undo' | 'redo') {
		const prevCaptureIds = this.doc.captureGroups.map((g) => g.id);
		const result = this.doc[dir]({
			selectedCaptureIds: this.ui.selectedCaptureIds,
			selectedImageIds: this.ui.selectedImageIds
		});
		if (!result) return;
		for (const id of prevCaptureIds) {
			if (!this.doc.captureById.has(id)) {
				this.ocr.abortCapture(id);
			}
		}
		this.ui.setSelection(result.prunedSelection);
		selectionModes.pruneActiveModes(this.runtime);
		this.scheduleRender();
		const imageEntries: Array<{ id: string; blob: Blob }> = [];
		for (const id of result.imageDiff.changedIds) {
			const blob = this.doc.getImageBlob(id);
			if (blob) {
				imageEntries.push({ id, blob });
			}
		}
		if (imageEntries.length > 0) {
			this.persistence.persistImages(imageEntries);
		}
		if (result.imageDiff.removedIds.length > 0) {
			this.persistence.removeImages(result.imageDiff.removedIds);
		}
		this.persistence.schedulePersist();
	}
	undo = () => this.restoreHistory('undo');
	redo = () => this.restoreHistory('redo');
	private resetTransientState(): void {
		this.input.resetTransientState();
		this.draftCapture.resetTransientState();
		cameraActions.clearZoomAnnounceTimer(this.zoomTimer);
		this.clearCopyTimer();
		this.ui.resetTransientUiState();
	}

	clearCanvas = () => {
		if (!this.hasContent) return;
		this.doc.pushUndoSnapshot();
		const { removedImageIds } = this.doc.clearDocument(false);
		this.ocr.abortAll();
		this.resetTransientState();
		this.scheduleRender();
		if (removedImageIds.length > 0) {
			this.persistence.removeImages(removedImageIds);
		}
		this.persistence.schedulePersist();
	};
	clearAllData = async () => {
		this.clearGeneration += 1;
		this.imageDecoder.reset();
		this.ocr.abortAll();
		this.doc.clearDocument(true);
		this.resetTransientState();
		this.ui.resetCamera();
		this.scheduleRender();
		await this.persistence.clearAllAndDeleteDatabase();
	};

	panBy = (dx: number, dy: number) => cameraActions.panBy(this.runtime, dx, dy);
	zoomIn = () => cameraActions.zoomIn(this.runtime, this.zoomTimer);
	zoomOut = () => cameraActions.zoomOut(this.runtime, this.zoomTimer);
	resetView = () => cameraActions.resetView(this.runtime, this.zoomTimer);
	fitAllContent = () => cameraActions.fitAllContent(this.runtime, this.zoomTimer);
	focusCapture = (id: string) => cameraActions.focusCapture(this.runtime, id);
	focusImage = (id: string) => cameraActions.focusImage(this.runtime, id);
	closePopover = (id?: string) => selectionModes.closePopover(this.runtime, id);

	startHandleDrag = (e: PointerEvent, g: CaptureGroup) => this.input.startHandleDrag(e, g);
	startImageHandleDrag = (e: PointerEvent, img: CanvasImage) =>
		this.input.startImageHandleDrag(e, img);
	moveHandleDrag = (e: PointerEvent) => this.input.moveHandleDrag(e);
	finishHandleDrag = (e: PointerEvent) => this.input.finishHandleDrag(e);
	handleCanvasDblClick = (e: MouseEvent) => this.input.handleCanvasDblClick(e);
	handlePopoverDblClick = (e: MouseEvent, g: CaptureGroup) =>
		this.input.handlePopoverDblClick(e, g);
	handlePointerDown = (e: PointerEvent) => this.input.handlePointerDown(e);
	handlePointerMove = (e: PointerEvent) => this.input.handlePointerMove(e);
	finishPointer = (e: PointerEvent) => this.input.finishPointer(e);
	handleWheel = (e: WheelEvent) => cameraActions.handleWheel(this.runtime, e);
	handlePaste = (e: ClipboardEvent) => mediaIngestion.handlePaste(this.mediaRuntime, e);
	handleDragOver = (e: DragEvent) => mediaIngestion.handleDragOver(this.mediaRuntime, e);
	handleDragLeave = (e: DragEvent) => mediaIngestion.handleDragLeave(this.mediaRuntime, e);
	handleDrop = (e: DragEvent) => mediaIngestion.handleDrop(this.mediaRuntime, e);
	handleKeyDown = (e: KeyboardEvent) => keyboardRouter.handleKeyDown(this.keyboardRuntime, e);
	handleKeyUp = (e: KeyboardEvent) => keyboardRouter.handleKeyUp(this.keyboardRuntime, e);
	handleWindowBlur = () => keyboardRouter.handleWindowBlur(this.keyboardRuntime);

	dispose = () => {
		this.disposed = true;
		this.renderer.dispose();
		this.imageDecoder.dispose();
		this.doc.disposeBitmaps();
		cameraActions.clearZoomAnnounceTimer(this.zoomTimer);
		this.ocr.abortAll();
		this.persistence.flush();
		this.clearCopyTimer();
	};
}
