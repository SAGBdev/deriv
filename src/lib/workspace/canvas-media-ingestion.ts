import { screenToWorld } from '#lib/canvas/camera.ts';
import type { Camera } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import type { ViewportRect } from './canvas-viewport-adapter.ts';
import { isTypingTarget } from './keyboard.ts';

export interface CanvasMediaIngestionStatePort {
	readonly camera: Camera;
	setDragOver: (dragOver: boolean) => void;
}

export type CanvasMediaIngestionDocPort = Pick<CanvasDocumentState, 'hasCopiedCaptures'>;

export interface CanvasMediaIngestionViewportPort {
	hasCanvas: () => boolean;
	getCanvasRect: () => ViewportRect;
}

export interface CanvasMediaIngestionContext {
	doc: CanvasMediaIngestionDocPort;
	state: CanvasMediaIngestionStatePort;
	viewport: CanvasMediaIngestionViewportPort;
	addCanvasImage: (blob: Blob, anchorWorld?: { x: number; y: number }) => Promise<void>;
	pasteCopiedCaptures: () => void;
}

export function extractImageFile(dataTransfer: DataTransfer | null): File | null {
	if (!dataTransfer) return null;
	if (dataTransfer.items) {
		for (const item of dataTransfer.items) {
			if (item.kind === 'file' && item.type.startsWith('image/')) {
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

export class CanvasMediaIngestion {
	private readonly ctx: CanvasMediaIngestionContext;

	constructor(ctx: CanvasMediaIngestionContext) {
		this.ctx = ctx;
	}

	handlePaste = (e: ClipboardEvent): void => {
		if (isTypingTarget(e.target)) return;
		const file = extractImageFile(e.clipboardData);
		if (file) {
			e.preventDefault();
			void this.ctx.addCanvasImage(file);
			return;
		}
		if (this.ctx.doc.hasCopiedCaptures()) {
			e.preventDefault();
			this.ctx.pasteCopiedCaptures();
		}
	};

	handleDragOver = (e: DragEvent): void => {
		if (!e.dataTransfer) return;
		const hasImage =
			Array.from(e.dataTransfer.items ?? []).some(
				(item) => item.kind === 'file' && item.type.startsWith('image/')
			) || Array.from(e.dataTransfer.files ?? []).some((file) => file.type.startsWith('image/'));
		if (!hasImage) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'copy';
		this.ctx.state.setDragOver(true);
	};

	handleDragLeave = (e: DragEvent): void => {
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
		this.ctx.state.setDragOver(false);
	};

	handleDrop = (e: DragEvent): void => {
		this.ctx.state.setDragOver(false);
		const file = extractImageFile(e.dataTransfer);
		if (!file) return;
		e.preventDefault();
		const dropWorld = this.ctx.viewport.hasCanvas()
			? (() => {
					const canvasRect = this.ctx.viewport.getCanvasRect();
					return screenToWorld(
						e.clientX - canvasRect.left,
						e.clientY - canvasRect.top,
						this.ctx.state.camera
					);
				})()
			: undefined;
		void this.ctx.addCanvasImage(file, dropWorld);
	};
}
