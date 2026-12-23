import { SvelteSet } from 'svelte/reactivity';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import { MAX_CAMERA_ZOOM, MIN_CAMERA_ZOOM } from './canvas-camera-controller.ts';
import { PEN_SIZES, type ChainFormat, type WorkspaceMode } from './types.ts';

/**
 * Single-owner reactive UI state store for the canvas workspace.
 * Enforces selection, overlay, hover, and interaction-mode invariants through atomic transitions.
 */
export class CanvasUiState {
	private _mode = $state<WorkspaceMode>('write');
	private _penWidth = $state<number>(PEN_SIZES[1].width);
	private _camera = $state<Camera>({ x: 0, y: 0, zoom: 1 });
	private _spacePressed = $state(false);
	private _ctrlPressed = $state(false);
	private _isPanning = $state(false);
	private _selectedImageIds = $state<string[]>([]);
	private _hoveredImageId = $state<string | null>(null);
	private _selectedCaptureIds = $state<string[]>([]);
	private _hoveredCaptureId = $state<string | null>(null);
	private _selectedLinkId = $state<string | null>(null);
	private _hoveredLinkId = $state<string | null>(null);
	private _openChainId = $state<string | null>(null);
	private _zoomedChainId = $state<string | null>(null);
	private _chainFormat = $state<ChainFormat>('aligned');
	private _copiedChainId = $state<string | null>(null);
	private _openCaptureIds = $state<string[]>([]);
	private _hiddenCaptureIds: string[] = [];
	private _zoomedCaptureId = $state<string | null>(null);
	private _copiedCaptureId = $state<string | null>(null);
	private _transitioningCaptureId = $state<string | null>(null);
	private _movingCaptureId = $state<string | null>(null);
	private _movingImageId = $state<string | null>(null);
	private _linkingFromCaptureId = $state<string | null>(null);
	private _draftCaptureRect = $state<Rect | null>(null);
	private _isDragOver = $state(false);
	private _viewportWidth = $state(0);
	private _viewportHeight = $state(0);

	get mode(): WorkspaceMode {
		return this._mode;
	}
	get penWidth(): number {
		return this._penWidth;
	}
	get camera(): Camera {
		return this._camera;
	}
	get spacePressed(): boolean {
		return this._spacePressed;
	}
	get ctrlPressed(): boolean {
		return this._ctrlPressed;
	}
	get isPanning(): boolean {
		return this._isPanning;
	}
	get selectedImageIds(): readonly string[] {
		return this._selectedImageIds;
	}
	get hoveredImageId(): string | null {
		return this._hoveredImageId;
	}
	get selectedCaptureIds(): readonly string[] {
		return this._selectedCaptureIds;
	}
	get hoveredCaptureId(): string | null {
		return this._hoveredCaptureId;
	}
	get selectedLinkId(): string | null {
		return this._selectedLinkId;
	}
	get hoveredLinkId(): string | null {
		return this._hoveredLinkId;
	}
	get openChainId(): string | null {
		return this._openChainId;
	}
	get zoomedChainId(): string | null {
		return this._zoomedChainId;
	}
	get chainFormat(): ChainFormat {
		return this._chainFormat;
	}
	get copiedChainId(): string | null {
		return this._copiedChainId;
	}
	get zoomedCaptureId(): string | null {
		return this._zoomedCaptureId;
	}
	get copiedCaptureId(): string | null {
		return this._copiedCaptureId;
	}
	get transitioningCaptureId(): string | null {
		return this._transitioningCaptureId;
	}
	get movingCaptureId(): string | null {
		return this._movingCaptureId;
	}
	get movingImageId(): string | null {
		return this._movingImageId;
	}
	get linkingFromCaptureId(): string | null {
		return this._linkingFromCaptureId;
	}
	get draftCaptureRect(): Rect | null {
		return this._draftCaptureRect;
	}
	get isDragOver(): boolean {
		return this._isDragOver;
	}
	get viewportWidth(): number {
		return this._viewportWidth;
	}
	get viewportHeight(): number {
		return this._viewportHeight;
	}

	readonly effectiveMode = $derived<WorkspaceMode>(this._ctrlPressed ? 'select' : this._mode);
	readonly selectedImageSet = $derived(new SvelteSet(this._selectedImageIds));
	readonly selectedCaptureSet = $derived(new SvelteSet(this._selectedCaptureIds));
	readonly openCaptureSet = $derived(new SvelteSet(this._openCaptureIds));
	readonly hasSelection = $derived(
		this._selectedCaptureIds.length > 0 ||
			this._selectedImageIds.length > 0 ||
			this._selectedLinkId !== null
	);
	readonly hasHoverTarget = $derived(
		this._hoveredCaptureId !== null || this._hoveredImageId !== null || this._hoveredLinkId !== null
	);
	readonly zoomPercent = $derived(Math.round(this._camera.zoom * 100));
	readonly canZoomIn = $derived(this._camera.zoom < MAX_CAMERA_ZOOM - 1e-6);
	readonly canZoomOut = $derived(this._camera.zoom > MIN_CAMERA_ZOOM + 1e-6);

	setMode = (mode: WorkspaceMode): void => {
		this._mode = mode;
	};

	setPenWidth = (width: number): void => {
		this._penWidth = width;
		this._mode = 'write';
	};

	setCamera = (camera: Camera): void => {
		this._camera = camera;
	};

	resetCamera = (): void => {
		this._camera = { x: 0, y: 0, zoom: 1 };
	};

	setViewportSize = (width: number, height: number): void => {
		this._viewportWidth = width;
		this._viewportHeight = height;
	};

	setSpacePressed = (pressed: boolean): void => {
		this._spacePressed = pressed;
	};

	setCtrlPressed = (pressed: boolean): void => {
		this._ctrlPressed = pressed;
	};

	clearModifierKeys = (): void => {
		this._ctrlPressed = false;
		this._spacePressed = false;
	};

	setPanning = (panning: boolean): void => {
		this._isPanning = panning;
	};

	selectSingleCapture = (id: string): void => {
		this._selectedCaptureIds = [id];
		this._selectedImageIds = [];
		this._selectedLinkId = null;
	};

	selectCapture = (id: string): void => {
		if (!this.selectedCaptureSet.has(id)) {
			this._selectedCaptureIds = [id];
		}
		this._selectedImageIds = [];
		this._selectedLinkId = null;
	};

	selectCaptures = (ids: readonly string[]): void => {
		this._selectedCaptureIds = [...ids];
		this._selectedImageIds = [];
		this._selectedLinkId = null;
	};

	selectSingleImage = (id: string): void => {
		this._selectedImageIds = [id];
		this._selectedCaptureIds = [];
		this._selectedLinkId = null;
	};

	selectImage = (id: string): void => {
		if (!this.selectedImageSet.has(id)) {
			this._selectedImageIds = [id];
		}
		this._selectedCaptureIds = [];
		this._selectedLinkId = null;
	};

	selectLink = (id: string): void => {
		this._selectedLinkId = id;
		this._selectedCaptureIds = [];
		this._selectedImageIds = [];
	};

	clearSelectedLink = (ifMatchesId?: string): void => {
		if (ifMatchesId === undefined || this._selectedLinkId === ifMatchesId) {
			this._selectedLinkId = null;
		}
	};

	addCaptureToSelection = (id: string): void => {
		if (!this.selectedCaptureSet.has(id)) {
			this._selectedCaptureIds = [...this._selectedCaptureIds, id];
		}
		this._selectedLinkId = null;
	};

	addImageToSelection = (id: string): void => {
		if (!this.selectedImageSet.has(id)) {
			this._selectedImageIds = [...this._selectedImageIds, id];
		}
		this._selectedLinkId = null;
	};

	removeCaptureFromSelection = (id: string): void => {
		if (this.selectedCaptureSet.has(id)) {
			this._selectedCaptureIds = this._selectedCaptureIds.filter((item) => item !== id);
		}
	};

	removeImageFromSelection = (id: string): void => {
		if (this.selectedImageSet.has(id)) {
			this._selectedImageIds = this._selectedImageIds.filter((item) => item !== id);
		}
	};

	setSelection = (selection: {
		selectedCaptureIds: readonly string[];
		selectedImageIds: readonly string[];
		selectedLinkId?: string | null;
	}): void => {
		this._selectedCaptureIds = [...selection.selectedCaptureIds];
		this._selectedImageIds = [...selection.selectedImageIds];
		this._selectedLinkId = selection.selectedLinkId ?? null;
	};

	clearSelection = (): void => {
		this._selectedCaptureIds = [];
		this._selectedImageIds = [];
		this._selectedLinkId = null;
	};

	setHoverTargets = (targets: {
		captureId: string | null;
		imageId: string | null;
		linkId: string | null;
	}): boolean => {
		if (
			targets.captureId === this._hoveredCaptureId &&
			targets.imageId === this._hoveredImageId &&
			targets.linkId === this._hoveredLinkId
		) {
			return false;
		}
		this._hoveredCaptureId = targets.captureId;
		this._hoveredImageId = targets.imageId;
		this._hoveredLinkId = targets.linkId;
		return true;
	};

	clearHoverTargets = (): boolean =>
		this.setHoverTargets({ captureId: null, imageId: null, linkId: null });

	openChain = (chainId: string): void => {
		this._openChainId = chainId;
	};

	closeChainOverlays = (): void => {
		this._openChainId = null;
		this._zoomedChainId = null;
	};

	toggleChainPopover = (chainId: string): void => {
		if (this._openChainId === chainId) {
			this._openChainId = null;
			if (this._zoomedChainId === chainId) {
				this._zoomedChainId = null;
			}
		} else {
			this._openChainId = chainId;
		}
	};

	toggleChainZoom = (chainId: string): void => {
		if (this._zoomedChainId === chainId) {
			this._zoomedChainId = null;
		} else {
			this._openChainId = chainId;
			this._zoomedChainId = chainId;
		}
	};

	clearZoomedChain = (): void => {
		this._zoomedChainId = null;
	};

	pruneChainOverlays = (validIds: ReadonlySet<string>): void => {
		if (this._openChainId && !validIds.has(this._openChainId)) {
			this._openChainId = null;
		}
		if (this._zoomedChainId && !validIds.has(this._zoomedChainId)) {
			this._zoomedChainId = null;
		}
	};

	setChainFormat = (format: ChainFormat): void => {
		this._chainFormat = format;
	};

	setCopiedChainId = (chainId: string | null): void => {
		this._copiedChainId = chainId;
	};

	clearCopiedChainIdIf = (chainId: string): void => {
		if (this._copiedChainId === chainId) {
			this._copiedChainId = null;
		}
	};

	openCapture = (captureId: string): void => {
		if (!this.openCaptureSet.has(captureId)) {
			this._openCaptureIds = [...this._openCaptureIds, captureId];
		}
	};

	openCaptures = (captureIds: readonly string[]): void => {
		if (captureIds.length === 0) return;
		const additions: string[] = [];
		for (const id of captureIds) {
			if (!this.openCaptureSet.has(id) && !additions.includes(id)) {
				additions.push(id);
			}
		}
		if (additions.length > 0) {
			this._openCaptureIds = [...this._openCaptureIds, ...additions];
		}
	};

	getHiddenCaptureIds(): readonly string[] {
		return this._hiddenCaptureIds;
	}

	setHiddenCaptureIds(ids: readonly string[]): void {
		this._hiddenCaptureIds = [...ids];
	}

	clearHiddenCaptureIds(): void {
		this._hiddenCaptureIds = [];
	}

	toggleCapturePopover = (captureId: string): void => {
		this._hiddenCaptureIds = [];
		if (this.openCaptureSet.has(captureId)) {
			this._openCaptureIds = this._openCaptureIds.filter((id) => id !== captureId);
			if (this._zoomedCaptureId === captureId) {
				this._zoomedCaptureId = null;
			}
		} else {
			this._openCaptureIds = [...this._openCaptureIds, captureId];
		}
	};

	toggleCaptureZoom = (captureId: string): void => {
		if (this._zoomedCaptureId === captureId) {
			this._zoomedCaptureId = null;
		} else {
			this.openCapture(captureId);
			this._zoomedCaptureId = captureId;
		}
	};

	closeCapturePopovers = (captureId?: string): boolean => {
		if (captureId === undefined) {
			const changed = this._openCaptureIds.length > 0 || this._zoomedCaptureId !== null;
			this._openCaptureIds = [];
			this._zoomedCaptureId = null;
			return changed;
		}
		const wasOpen = this.openCaptureSet.has(captureId);
		const wasZoomed = this._zoomedCaptureId === captureId;
		if (!wasOpen && !wasZoomed) return false;
		if (wasOpen) {
			this._openCaptureIds = this._openCaptureIds.filter((id) => id !== captureId);
		}
		if (wasZoomed) {
			this._zoomedCaptureId = null;
		}
		return true;
	};

	pruneCaptureOverlays = (validIds: ReadonlySet<string>): void => {
		const nextOpen = this._openCaptureIds.filter((id) => validIds.has(id));
		if (nextOpen.length !== this._openCaptureIds.length) {
			this._openCaptureIds = nextOpen;
		}
		if (this._zoomedCaptureId && !validIds.has(this._zoomedCaptureId)) {
			this._zoomedCaptureId = null;
		}
		if (this._copiedCaptureId && !validIds.has(this._copiedCaptureId)) {
			this._copiedCaptureId = null;
		}
	};

	setCopiedCaptureId = (captureId: string | null): void => {
		this._copiedCaptureId = captureId;
	};

	clearCopiedCaptureIdIf = (captureId: string): void => {
		if (this._copiedCaptureId === captureId) {
			this._copiedCaptureId = null;
		}
	};

	setMovingCaptureId = (id: string | null): void => {
		if (id !== null) {
			this._movingImageId = null;
			this._linkingFromCaptureId = null;
		}
		this._movingCaptureId = id;
	};

	setMovingImageId = (id: string | null): void => {
		if (id !== null) {
			this._movingCaptureId = null;
			this._linkingFromCaptureId = null;
		}
		this._movingImageId = id;
	};

	setLinkingFromCaptureId = (id: string | null): void => {
		if (id !== null) {
			this._movingCaptureId = null;
			this._movingImageId = null;
		}
		this._linkingFromCaptureId = id;
	};

	setDraftCaptureRect = (rect: Rect | null): void => {
		this._draftCaptureRect = rect;
	};

	setTransitioningCaptureId = (id: string | null): void => {
		this._transitioningCaptureId = id;
	};

	clearTransitioningCaptureIdIf = (id: string): void => {
		if (this._transitioningCaptureId === id) {
			this._transitioningCaptureId = null;
		}
	};

	setDragOver = (dragOver: boolean): void => {
		this._isDragOver = dragOver;
	};

	resetTransientUiState = (): void => {
		this._selectedImageIds = [];
		this._hoveredImageId = null;
		this._selectedCaptureIds = [];
		this._hoveredCaptureId = null;
		this._selectedLinkId = null;
		this._hoveredLinkId = null;
		this._openChainId = null;
		this._zoomedChainId = null;
		this._copiedChainId = null;
		this._openCaptureIds = [];
		this._hiddenCaptureIds = [];
		this._zoomedCaptureId = null;
		this._copiedCaptureId = null;
		this._movingCaptureId = null;
		this._movingImageId = null;
		this._linkingFromCaptureId = null;
		this._draftCaptureRect = null;
		this._isPanning = false;
		this._isDragOver = false;
	};
}
