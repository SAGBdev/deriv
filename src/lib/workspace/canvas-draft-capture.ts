import { screenToWorld } from '#lib/canvas/camera.ts';
import { rectsIntersect, shrinkRectToStrokes } from '#lib/canvas/geometry.ts';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { browserPrefersReducedMotion } from './browser-env.ts';
import { getViewportCenter, type ViewportRect } from './canvas-viewport-adapter.ts';
import type { StorageSlice } from './storage.ts';
import {
	MIN_CAPTURE_SIZE,
	type CanvasControllerHost,
	type CaptureGroup,
	type ShrinkAnim,
	type WorkspaceMode
} from './types.ts';

const CAPTURE_PADDING = 16;
const DRAFT_DEFAULT_MIN_WIDTH = 200;
const DRAFT_DEFAULT_MAX_WIDTH = 360;
const DRAFT_DEFAULT_MIN_HEIGHT = 120;
const DRAFT_DEFAULT_MAX_HEIGHT = 200;
const DRAFT_MIN_SCREEN_SIZE = 32;
export const DRAFT_CAPTURE_STEP_PX = 24;

export interface CanvasDraftCaptureStatePort {
	readonly camera: Camera;
	readonly selectedImageSet: ReadonlySet<string>;
	readonly draftCaptureRect: Rect | null;
	setMode: (mode: WorkspaceMode) => void;
	selectSingleCapture: (id: string) => void;
	setDraftCaptureRect: (rect: Rect | null) => void;
}

export type CanvasDraftCaptureDocPort = Pick<
	CanvasDocumentState,
	'images' | 'strokes' | 'addCaptureGroup'
>;

export interface CanvasDraftCaptureViewportPort {
	getCanvasRect: () => ViewportRect;
	getStageSize?: () => { width: number; height: number };
	scheduleRender: () => void;
}

export interface CanvasDraftCapturePersistencePort {
	schedulePersist: (...slices: StorageSlice[]) => void;
}

export type CanvasDraftCaptureHostPort = Pick<
	CanvasControllerHost,
	'getActiveModelSummary' | 'prefersReducedMotion'
>;

export type DraftCaptureOutcome = 'committed' | 'cancelled';

export interface CanvasDraftCaptureContext {
	doc: CanvasDraftCaptureDocPort;
	state: CanvasDraftCaptureStatePort;
	viewport: CanvasDraftCaptureViewportPort;
	persistence: CanvasDraftCapturePersistencePort;
	host: CanvasDraftCaptureHostPort;
	runCaptureGroup: (group: CaptureGroup) => Promise<void>;
	announce: (message: string) => void;
	onDraftCaptureSettled?: (
		outcome: DraftCaptureOutcome,
		group: CaptureGroup | null,
		announceCancel: boolean
	) => void;
	exitMoveMode: (announceExit?: boolean) => void;
	cancelLinkPicker: (announceCancel?: boolean) => void;
}

export class CanvasDraftCaptureController {
	private shrinkAnims: Record<string, ShrinkAnim | undefined> = {};
	private readonly ctx: CanvasDraftCaptureContext;

	constructor(ctx: CanvasDraftCaptureContext) {
		this.ctx = ctx;
	}

	getShrinkAnims(): Readonly<Record<string, ShrinkAnim | undefined>> {
		return this.shrinkAnims;
	}

	pruneExpiredShrinkAnims(now: number): void {
		for (const [id, anim] of Object.entries(this.shrinkAnims)) {
			if (!anim || now - anim.start >= anim.duration) {
				delete this.shrinkAnims[id];
			}
		}
	}

	clearShrinkAnim(id: string): void {
		delete this.shrinkAnims[id];
	}

	resetTransientState(): void {
		for (const id of Object.keys(this.shrinkAnims)) {
			delete this.shrinkAnims[id];
		}
	}

	private commitCaptureGroup(
		targetRect: Rect,
		options?: { animateFrom?: Rect | null; announceMessage?: string }
	): CaptureGroup {
		const group: CaptureGroup = {
			id: crypto.randomUUID(),
			rect: targetRect,
			modelLabel: this.ctx.host.getActiveModelSummary(),
			modelOverride: null,
			latex: '',
			comment: '',
			ocrNote: null,
			ocrError: null,
			ocrProgress: null,
			isRecognizing: true
		};
		const reactiveGroup = this.ctx.doc.addCaptureGroup(group);
		this.ctx.state.selectSingleCapture(group.id);
		const animateFrom = options?.animateFrom ?? null;
		if (animateFrom && !(this.ctx.host.prefersReducedMotion ?? browserPrefersReducedMotion)()) {
			this.shrinkAnims[group.id] = {
				from: animateFrom,
				to: targetRect,
				start: performance.now(),
				duration: 180
			};
		}
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('captures');
		void this.ctx.runCaptureGroup(reactiveGroup);
		this.ctx.announce(options?.announceMessage ?? 'Created capture region and started OCR.');
		return reactiveGroup;
	}

	createCaptureFromRect = (
		rect: Rect,
		options?: { animateFrom?: Rect | null; announceMessage?: string }
	): CaptureGroup | null => {
		if (rect.width < MIN_CAPTURE_SIZE || rect.height < MIN_CAPTURE_SIZE) {
			return null;
		}
		const intersectsImage = this.ctx.doc.images.some((img) => rectsIntersect(img.rect, rect));
		if (intersectsImage) {
			return this.commitCaptureGroup(
				{ ...rect },
				{ animateFrom: null, announceMessage: options?.announceMessage }
			);
		}

		const tightRect = shrinkRectToStrokes(this.ctx.doc.strokes, rect);
		if (!tightRect) {
			return null;
		}

		const paddedRect: Rect = {
			x: tightRect.x - CAPTURE_PADDING,
			y: tightRect.y - CAPTURE_PADDING,
			width: tightRect.width + CAPTURE_PADDING * 2,
			height: tightRect.height + CAPTURE_PADDING * 2
		};
		return this.commitCaptureGroup(paddedRect, {
			animateFrom: options?.animateFrom ?? rect,
			announceMessage: options?.announceMessage
		});
	};

	captureSelectedOrStartDraft = (): CaptureGroup | null => {
		const selectedImages = this.ctx.doc.images.filter((img) =>
			this.ctx.state.selectedImageSet.has(img.id)
		);
		if (selectedImages.length > 0) {
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			for (const img of selectedImages) {
				if (img.rect.x < minX) minX = img.rect.x;
				if (img.rect.y < minY) minY = img.rect.y;
				if (img.rect.x + img.rect.width > maxX) maxX = img.rect.x + img.rect.width;
				if (img.rect.y + img.rect.height > maxY) maxY = img.rect.y + img.rect.height;
			}
			this.ctx.state.setDraftCaptureRect(null);
			return this.createCaptureFromRect(
				{ x: minX, y: minY, width: maxX - minX, height: maxY - minY },
				{
					animateFrom: null,
					announceMessage: 'Captured selected image and started OCR.'
				}
			);
		}

		this.ctx.state.setMode('capture');
		this.ctx.exitMoveMode(false);
		this.ctx.cancelLinkPicker(false);

		const { x: centerX, y: centerY, width, height } = getViewportCenter(this.ctx.viewport);
		const boxScreenW = Math.min(
			Math.max(width * 0.4, DRAFT_DEFAULT_MIN_WIDTH),
			Math.min(DRAFT_DEFAULT_MAX_WIDTH, Math.max(DRAFT_MIN_SCREEN_SIZE, width - 32))
		);
		const boxScreenH = Math.min(
			Math.max(height * 0.28, DRAFT_DEFAULT_MIN_HEIGHT),
			Math.min(DRAFT_DEFAULT_MAX_HEIGHT, Math.max(DRAFT_MIN_SCREEN_SIZE, height - 32))
		);
		const worldCenter = screenToWorld(centerX, centerY, this.ctx.state.camera);
		const worldW = Math.max(MIN_CAPTURE_SIZE * 2, boxScreenW / this.ctx.state.camera.zoom);
		const worldH = Math.max(MIN_CAPTURE_SIZE * 2, boxScreenH / this.ctx.state.camera.zoom);
		this.ctx.state.setDraftCaptureRect({
			x: worldCenter.x - worldW / 2,
			y: worldCenter.y - worldH / 2,
			width: worldW,
			height: worldH
		});
		this.ctx.viewport.scheduleRender();
		this.ctx.announce(
			'Draft capture box placed. Use arrow keys to move, Shift plus arrow keys to resize, Enter to run OCR, or Escape to cancel.'
		);
		return null;
	};

	nudgeDraftCapture = (screenDx: number, screenDy: number): void => {
		const rect = this.ctx.state.draftCaptureRect;
		if (!rect) return;
		const zoom = this.ctx.state.camera.zoom;
		this.ctx.state.setDraftCaptureRect({
			...rect,
			x: rect.x + screenDx / zoom,
			y: rect.y + screenDy / zoom
		});
		this.ctx.viewport.scheduleRender();
		const direction = screenDy < 0 ? 'up' : screenDy > 0 ? 'down' : screenDx < 0 ? 'left' : 'right';
		this.ctx.announce(`Moved capture box ${direction}.`);
	};

	resizeDraftCapture = (screenDw: number, screenDh: number): void => {
		const rect = this.ctx.state.draftCaptureRect;
		if (!rect) return;
		const zoom = this.ctx.state.camera.zoom;
		const minWorldSize = Math.max(MIN_CAPTURE_SIZE * 2, DRAFT_MIN_SCREEN_SIZE / zoom);
		const nextWidth = Math.max(minWorldSize, rect.width + screenDw / zoom);
		const nextHeight = Math.max(minWorldSize, rect.height + screenDh / zoom);
		if (nextWidth === rect.width && nextHeight === rect.height) {
			this.ctx.announce('Capture box is at minimum size.');
			return;
		}
		this.ctx.state.setDraftCaptureRect({
			x: rect.x - (nextWidth - rect.width) / 2,
			y: rect.y - (nextHeight - rect.height) / 2,
			width: nextWidth,
			height: nextHeight
		});
		this.ctx.viewport.scheduleRender();
		const action =
			screenDw > 0 ? 'wider' : screenDw < 0 ? 'narrower' : screenDh > 0 ? 'taller' : 'shorter';
		this.ctx.announce(`Resized capture box ${action}.`);
	};

	commitDraftCapture = (): CaptureGroup | null => {
		const rect = this.ctx.state.draftCaptureRect;
		if (!rect) return null;
		const group = this.createCaptureFromRect(rect, { animateFrom: rect });
		if (group) {
			this.ctx.state.setDraftCaptureRect(null);
			this.ctx.viewport.scheduleRender();
			this.ctx.onDraftCaptureSettled?.('committed', group, true);
			return group;
		}
		this.ctx.announce(
			'No strokes or image found in the capture box. Move or resize the box over math before running OCR.'
		);
		return null;
	};

	cancelDraftCapture = (announceCancel = true): void => {
		if (this.ctx.state.draftCaptureRect === null) return;
		this.ctx.state.setDraftCaptureRect(null);
		this.ctx.viewport.scheduleRender();
		if (announceCancel) this.ctx.announce('Cancelled draft capture box.');
		this.ctx.onDraftCaptureSettled?.('cancelled', null, announceCancel);
	};
}
