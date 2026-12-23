import { screenToWorld } from '#lib/canvas/camera.ts';
import { isTypingTarget } from './keyboard.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

export interface MediaIngestionRuntime extends Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport'
> {
	addCanvasImage: (blob: Blob, anchorWorld?: { x: number; y: number }) => Promise<void>;
	pasteCopiedCaptures: () => void;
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

export function handlePaste(rt: MediaIngestionRuntime, e: ClipboardEvent): void {
	if (isTypingTarget(e.target)) return;
	const file = extractImageFile(e.clipboardData);
	if (file) {
		e.preventDefault();
		void rt.addCanvasImage(file);
		return;
	}
	if (rt.doc.hasCopiedCaptures()) {
		e.preventDefault();
		rt.pasteCopiedCaptures();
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
	void rt.addCanvasImage(file, dropWorld);
}
