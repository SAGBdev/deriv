import { screenToWorld } from '#lib/canvas/camera.ts';
import type { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
import { computeViewportTiledRect, fitImageSizeToViewport } from './canvas-viewport-adapter.ts';
import { isTypingTarget } from './keyboard.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

export interface MediaIngestionRuntime extends Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'announce'
> {
	readonly persistence: Pick<
		CanvasPersistenceManager,
		| 'schedulePersist'
		| 'persistImage'
		| 'persistImages'
		| 'decodeImage'
		| 'compressImageInBackground'
	>;
	readonly isDisposed?: () => boolean;
	readonly getClearGeneration?: () => number;
}

function isImageItem(item: DataTransferItem): boolean {
	return item.kind === 'file' && item.type.startsWith('image/');
}

export function hasImageTransfer(dataTransfer: DataTransfer | null): boolean {
	if (!dataTransfer) return false;
	return (
		Array.from(dataTransfer.items ?? []).some(isImageItem) ||
		Array.from(dataTransfer.files ?? []).some((file) => file.type.startsWith('image/'))
	);
}

export function extractImageFile(dataTransfer: DataTransfer | null): File | null {
	if (!dataTransfer) return null;
	if (dataTransfer.items) {
		for (const item of dataTransfer.items) {
			if (isImageItem(item)) {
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
	rt.persistence.compressImageInBackground(canvas, sourceBlob, (blob) => {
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
		const canvas = await rt.persistence.decodeImage(sourceBlob);
		if (rt.isDisposed?.() || (rt.getClearGeneration?.() ?? 0) !== generation) return;
		placeCanvasImage(rt, canvas, sourceBlob, anchorWorld);
	} catch {
		if (!rt.isDisposed?.() && (rt.getClearGeneration?.() ?? 0) === generation) {
			rt.announce('Could not load image.');
		}
	}
}

export function handlePaste(rt: MediaIngestionRuntime, e: ClipboardEvent): void {
	if (isTypingTarget(e.target)) return;
	const file = extractImageFile(e.clipboardData);
	if (file) {
		e.preventDefault();
		void addCanvasImage(rt, file);
		return;
	}
	if (rt.doc.hasCopiedCaptures()) {
		e.preventDefault();
		pasteCopiedCaptures(rt);
	}
}

export function handleDragOver(rt: MediaIngestionRuntime, e: DragEvent): void {
	if (!e.dataTransfer || !hasImageTransfer(e.dataTransfer)) return;
	e.preventDefault();
	e.dataTransfer.dropEffect = 'copy';
	rt.state.setDragOver(true);
}

export function handleDragLeave(rt: MediaIngestionRuntime, e: DragEvent): void {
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
	rt.state.setDragOver(false);
}

export function handleDrop(rt: MediaIngestionRuntime, e: DragEvent): void {
	rt.state.setDragOver(false);
	const file = extractImageFile(e.dataTransfer);
	if (!file) return;
	e.preventDefault();
	const dropWorld = rt.viewport.hasCanvas()
		? (() => {
				const canvasRect = rt.viewport.getCanvasRect();
				return screenToWorld(
					e.clientX - canvasRect.left,
					e.clientY - canvasRect.top,
					rt.state.camera
				);
			})()
		: undefined;
	void addCanvasImage(rt, file, dropWorld);
}
