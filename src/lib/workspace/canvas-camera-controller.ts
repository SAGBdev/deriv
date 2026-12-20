import { zoomAtPoint } from '#lib/canvas/camera.ts';
import type { StorageSlice } from '#lib/canvas/storage.ts';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { getViewportCenter, type ViewportRect } from './canvas-viewport-adapter.ts';

export const MIN_CAMERA_ZOOM = 0.1;
export const MAX_CAMERA_ZOOM = 8;
const ZOOM_IN_STEP = 1.25;
const ZOOM_OUT_STEP = 0.8;
const ZOOM_ANNOUNCE_DEBOUNCE_MS = 150;

export interface CanvasCameraStatePort {
	camera: Camera;
	selectedCaptureIds: string[];
	selectedImageIds: string[];
	selectedLinkId: string | null;
	openChainId: string | null;
}

export type CanvasCameraDocPort = Pick<
	CanvasDocumentState,
	'getAllContentRects' | 'captureById' | 'chains'
>;

export interface CanvasCameraViewportPort {
	hasCanvas: () => boolean;
	getCanvasRect: () => ViewportRect;
	getStageSize?: () => { width: number; height: number };
	fitRects: (rects: readonly Rect[]) => Camera | null;
	scheduleRender: () => void;
}

export interface CanvasCameraPersistencePort {
	schedulePersist: (...slices: StorageSlice[]) => void;
}

export interface CanvasCameraContext {
	doc: CanvasCameraDocPort;
	state: CanvasCameraStatePort;
	viewport: CanvasCameraViewportPort;
	persistence: CanvasCameraPersistencePort;
	announce: (message: string) => void;
}

export class CanvasCameraController {
	private zoomAnnounceTimer: ReturnType<typeof setTimeout> | null = null;
	private readonly ctx: CanvasCameraContext;

	constructor(ctx: CanvasCameraContext) {
		this.ctx = ctx;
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

	private setCamera(next: Camera): void {
		this.ctx.state.camera = next;
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('camera');
	}

	panBy = (screenDx: number, screenDy: number): void => {
		const camera = this.ctx.state.camera;
		this.setCamera({
			...camera,
			x: camera.x + screenDx / camera.zoom,
			y: camera.y + screenDy / camera.zoom
		});
	};

	private zoomByFactor(factor: number): void {
		const { x: centerX, y: centerY } = getViewportCenter(this.ctx.viewport);
		const currentCamera = this.ctx.state.camera;
		const nextCamera = zoomAtPoint(
			currentCamera,
			centerX,
			centerY,
			factor,
			MIN_CAMERA_ZOOM,
			MAX_CAMERA_ZOOM
		);
		if (nextCamera === currentCamera) {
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
		this.ctx.state.selectedCaptureIds = [group.id];
		this.ctx.state.selectedImageIds = [];
		this.ctx.state.selectedLinkId = null;
		this.ctx.state.openChainId = null;
		group.open = true;
		this.setCamera(fitted);
	};

	focusChain = (chainId: string): void => {
		const chain = this.ctx.doc.chains.find((c) => c.id === chainId);
		const fitted = chain ? this.ctx.viewport.fitRects([chain.bounds]) : null;
		if (!chain || !fitted) return;
		this.ctx.state.openChainId = chain.id;
		this.ctx.state.selectedCaptureIds = [...chain.orderedIds];
		this.ctx.state.selectedImageIds = [];
		this.ctx.state.selectedLinkId = null;
		this.setCamera(fitted);
	};

	handleWheel = (e: WheelEvent): void => {
		if (!this.ctx.viewport.hasCanvas()) return;
		e.preventDefault();
		const rect = this.ctx.viewport.getCanvasRect();
		const sx = e.clientX - rect.left;
		const sy = e.clientY - rect.top;
		const zoomFactor = Math.exp(-e.deltaY * 0.0015);
		this.ctx.state.camera = zoomAtPoint(this.ctx.state.camera, sx, sy, zoomFactor);
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('camera');
	};
}
