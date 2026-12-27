import { screenToWorld } from '#lib/canvas/camera.ts';
import { compressCanvasForStorage, decodeImageBlobToCanvas } from '#lib/canvas/export.ts';
import {
	createMediaIngestionHandlers,
	extractImageFile,
	hasImageTransfer
} from '#lib/media/dom-input.ts';
import type { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
import { computeViewportTiledRect, fitImageSizeToViewport } from './canvas-viewport-adapter.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

export { extractImageFile, hasImageTransfer };

export function decodeImage(blob: Blob): Promise<HTMLCanvasElement> {
	return decodeImageBlobToCanvas(blob);
}

export function compressImageInBackground(
	canvas: HTMLCanvasElement,
	sourceBlob: Blob | undefined,
	onReady: (blob: Blob) => void
): void {
	void compressCanvasForStorage(canvas)
		.then((blob) => onReady(blob))
		.catch(() => {
			if (sourceBlob) onReady(sourceBlob);
		});
}

export interface MediaIngestionRuntime extends Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'announce'
> {
	readonly persistence: Pick<
		CanvasPersistenceManager,
		'schedulePersist' | 'persistImage' | 'persistImages'
	>;
	readonly decodeImage?: (blob: Blob) => Promise<HTMLCanvasElement>;
	readonly compressImageInBackground?: (
		canvas: HTMLCanvasElement,
		sourceBlob: Blob | undefined,
		onReady: (blob: Blob) => void
	) => void;
	readonly isDisposed?: () => boolean;
	readonly getClearGeneration?: () => number;
}

export function pasteCopiedCaptures(rt: MediaIngestionRuntime): void {
	const bounds = rt.doc.getCopiedCaptureBounds();
	if (!bounds) return;
	const targetRect = computeViewportTiledRect(
		{ width: bounds.width, height: bounds.height },
		rt.viewport.getStageSize(),
		rt.state.camera,
		rt.doc.getPlacementObstacleRects()
	);
	const pasted = rt.doc.pasteCopiedCaptures(targetRect);
	if (!pasted) return;
	rt.state.setSelection({
		selectedCaptureIds: pasted.captureGroups.map((g) => g.id),
		selectedImageIds: pasted.images.map((i) => i.id)
	});
	rt.viewport.scheduleRender();
	const imageEntries: Array<{ id: string; blob: Blob }> = [];
	for (const img of pasted.images) {
		const blob = rt.doc.getImageBlob(img.id);
		if (blob) {
			imageEntries.push({ id: img.id, blob });
		}
	}
	if (imageEntries.length > 0) {
		rt.persistence.persistImages(imageEntries);
	}
	rt.persistence.schedulePersist();
}

export function placeCanvasImage(
	rt: MediaIngestionRuntime,
	canvas: HTMLCanvasElement,
	sourceBlob?: Blob,
	anchorWorld?: { x: number; y: number }
): void {
	const stageSize = rt.viewport.getStageSize();
	const rect = computeViewportTiledRect(
		fitImageSizeToViewport(
			{ width: canvas.width, height: canvas.height },
			stageSize,
			rt.state.camera
		),
		stageSize,
		rt.state.camera,
		rt.doc.getPlacementObstacleRects(),
		anchorWorld
	);
	const image = rt.doc.placeCanvasImage(canvas, rect, sourceBlob);
	rt.state.selectSingleImage(image.id);
	rt.viewport.scheduleRender();
	const generation = rt.getClearGeneration?.() ?? 0;
	const compress = rt.compressImageInBackground ?? compressImageInBackground;
	compress(canvas, sourceBlob, (blob) => {
		if (rt.isDisposed?.() || (rt.getClearGeneration?.() ?? 0) !== generation) return;
		if (rt.doc.setImageBlobIfReferenced(image.id, blob) === 'live') {
			rt.persistence.persistImage(image.id, blob);
			rt.persistence.schedulePersist();
		}
	});
}

export async function addCanvasImage(
	rt: MediaIngestionRuntime,
	sourceBlob: Blob,
	anchorWorld?: { x: number; y: number }
): Promise<void> {
	const generation = rt.getClearGeneration?.() ?? 0;
	try {
		const decode = rt.decodeImage ?? decodeImage;
		const canvas = await decode(sourceBlob);
		if (rt.isDisposed?.() || (rt.getClearGeneration?.() ?? 0) !== generation) return;
		placeCanvasImage(rt, canvas, sourceBlob, anchorWorld);
	} catch {
		if (!rt.isDisposed?.() && (rt.getClearGeneration?.() ?? 0) === generation) {
			rt.announce('Could not load image.');
		}
	}
}

function createWorkspaceMediaHandlers(rt: MediaIngestionRuntime) {
	return createMediaIngestionHandlers({
		onImage: (file, event) => {
			if (typeof DragEvent !== 'undefined' ? event instanceof DragEvent : 'clientX' in event) {
				const dragEvent = event as DragEvent;
				const dropWorld = rt.viewport.hasCanvas()
					? (() => {
							const canvasRect = rt.viewport.getCanvasRect();
							return screenToWorld(
								dragEvent.clientX - canvasRect.left,
								dragEvent.clientY - canvasRect.top,
								rt.state.camera
							);
						})()
					: undefined;
				void addCanvasImage(rt, file, dropWorld);
				return;
			}
			void addCanvasImage(rt, file);
		},
		onUnhandledPaste: (event) => {
			if (rt.doc.hasCopiedCaptures()) {
				event.preventDefault();
				pasteCopiedCaptures(rt);
			}
		},
		onDragStateChange: (active) => {
			rt.state.setDragOver(active);
		}
	});
}

export function handlePaste(rt: MediaIngestionRuntime, e: ClipboardEvent): void {
	createWorkspaceMediaHandlers(rt).handlePaste(e);
}

export function handleDragOver(rt: MediaIngestionRuntime, e: DragEvent): void {
	createWorkspaceMediaHandlers(rt).handleDragOver(e);
}

export function handleDragLeave(rt: MediaIngestionRuntime, e: DragEvent): void {
	createWorkspaceMediaHandlers(rt).handleDragLeave(e);
}

export function handleDrop(rt: MediaIngestionRuntime, e: DragEvent): void {
	createWorkspaceMediaHandlers(rt).handleDrop(e);
}
