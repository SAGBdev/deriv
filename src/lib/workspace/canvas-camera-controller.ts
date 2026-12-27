import { MAX_CAMERA_ZOOM, MIN_CAMERA_ZOOM, zoomAtPoint } from '#lib/canvas/camera.ts';
import type { Camera } from '#lib/canvas/types.ts';
import { focusCaptureSelection, focusImageSelection } from './canvas-selection-modes.ts';
import { getViewportCenter } from './canvas-viewport-adapter.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

const ZOOM_IN_STEP = 1.25;
const ZOOM_OUT_STEP = 0.8;
const ZOOM_ANNOUNCE_DEBOUNCE_MS = 150;

export type CameraRuntime = Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'persistence' | 'announce'
>;

export interface CameraZoomTimer {
	id: ReturnType<typeof setTimeout> | null;
}

export function clearZoomAnnounceTimer(timer: CameraZoomTimer): void {
	if (timer.id !== null) {
		clearTimeout(timer.id);
		timer.id = null;
	}
}

function announceZoomDebounced(rt: CameraRuntime, timer: CameraZoomTimer, message: string): void {
	clearZoomAnnounceTimer(timer);
	timer.id = setTimeout(() => {
		timer.id = null;
		rt.announce(message);
	}, ZOOM_ANNOUNCE_DEBOUNCE_MS);
}

function setCamera(rt: CameraRuntime, next: Camera): void {
	rt.state.setCamera(next);
	rt.viewport.scheduleRender();
	rt.persistence.schedulePersist();
}

export function panBy(rt: CameraRuntime, screenDx: number, screenDy: number): void {
	const camera = rt.state.camera;
	setCamera(rt, {
		...camera,
		x: camera.x + screenDx / camera.zoom,
		y: camera.y + screenDy / camera.zoom
	});
}

function zoomByFactor(rt: CameraRuntime, timer: CameraZoomTimer, factor: number): void {
	const { x: centerX, y: centerY } = getViewportCenter(rt.viewport);
	const currentCamera = rt.state.camera;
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
		announceZoomDebounced(rt, timer, `Zoom at ${limitPercent}% limit.`);
		return;
	}
	setCamera(rt, nextCamera);
	announceZoomDebounced(rt, timer, `Zoom ${Math.round(nextCamera.zoom * 100)}%.`);
}

export function zoomIn(rt: CameraRuntime, timer: CameraZoomTimer): void {
	zoomByFactor(rt, timer, ZOOM_IN_STEP);
}

export function zoomOut(rt: CameraRuntime, timer: CameraZoomTimer): void {
	zoomByFactor(rt, timer, ZOOM_OUT_STEP);
}

export function resetView(rt: CameraRuntime, timer: CameraZoomTimer): void {
	clearZoomAnnounceTimer(timer);
	rt.announce('Canvas view reset to 100%.');
	setCamera(rt, { x: 0, y: 0, zoom: 1 });
}

export function fitAllContent(rt: CameraRuntime, timer: CameraZoomTimer): void {
	const rects = rt.doc.getAllContentRects();
	if (rects.length === 0) {
		if (rt.viewport.hasCanvas()) resetView(rt, timer);
		return;
	}
	const fitted = rt.viewport.fitRects(rects);
	if (fitted) setCamera(rt, fitted);
}

export function focusCapture(rt: CameraRuntime, id: string): void {
	const group = rt.doc.captureById.get(id);
	const fitted = group ? rt.viewport.fitRects([group.rect]) : null;
	if (!group || !fitted) return;
	focusCaptureSelection(rt, group.id);
	setCamera(rt, fitted);
}

export function focusImage(rt: CameraRuntime, id: string): void {
	const image = rt.doc.images.find((img) => img.id === id);
	const fitted = image ? rt.viewport.fitRects([image.rect]) : null;
	if (!image || !fitted) return;
	focusImageSelection(rt, image.id);
	setCamera(rt, fitted);
}

export function handleWheel(rt: CameraRuntime, e: WheelEvent): void {
	if (!rt.viewport.hasCanvas()) return;
	e.preventDefault();
	const rect = rt.viewport.getCanvasRect();
	const sx = e.clientX - rect.left;
	const sy = e.clientY - rect.top;
	const zoomFactor = Math.exp(-e.deltaY * 0.0015);
	setCamera(rt, zoomAtPoint(rt.state.camera, sx, sy, zoomFactor, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM));
}
