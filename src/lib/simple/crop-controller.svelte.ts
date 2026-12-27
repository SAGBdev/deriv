import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
import {
	buildCropScrimPath,
	drawCropRect,
	moveCropRect,
	resizeCropCorner,
	setCropEdgePercent,
	type CornerMode,
	type CropEdgeField
} from './crop-geometry.ts';
import { clamp01, MIN_CROP_FRACTION } from './image.ts';
import type { NormalizedRect } from './types.ts';

export type CropDragMode = 'draw' | 'move' | CornerMode;

export interface CropInteractionControllerDeps {
	announce?: (message: string) => void;
	requestFrame?: (callback: FrameRequestCallback) => number;
	cancelFrame?: (handle: number) => void;
	onFocusCropBox?: () => void;
	onFocusSelectButton?: () => void;
}

const KEYBOARD_STEP_SMALL = 0.01;
const KEYBOARD_STEP_LARGE = 0.05;
export const DEFAULT_CROP_RECT: NormalizedRect = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };

interface DragState {
	mode: CropDragMode;
	pointerId: number;
	startX: number;
	startY: number;
	originRect: NormalizedRect;
	surfaceRect: DOMRect;
}

function getNormalizedPointFromClient(
	clientX: number,
	clientY: number,
	rect: DOMRect | null
): { x: number; y: number } | null {
	if (!rect || rect.width <= 0 || rect.height <= 0) return null;
	return {
		x: clamp01((clientX - rect.left) / rect.width),
		y: clamp01((clientY - rect.top) / rect.height)
	};
}

export class CropInteractionController {
	crop = $state<NormalizedRect | null>(null);

	readonly hasSelection = $derived(
		this.crop !== null &&
			this.crop.width >= MIN_CROP_FRACTION &&
			this.crop.height >= MIN_CROP_FRACTION
	);
	readonly scrimPath = $derived(buildCropScrimPath(this.crop));
	readonly cropLeftPct = $derived(this.crop ? Math.round(this.crop.x * 100) : 0);
	readonly cropTopPct = $derived(this.crop ? Math.round(this.crop.y * 100) : 0);
	readonly cropWidthPct = $derived(this.crop ? Math.round(this.crop.width * 100) : 0);
	readonly cropHeightPct = $derived(this.crop ? Math.round(this.crop.height * 100) : 0);

	private readonly announce: (message: string) => void;
	private readonly requestFrame: (callback: FrameRequestCallback) => number;
	private readonly cancelFrame: (handle: number) => void;
	private readonly onFocusCropBox?: () => void;
	private readonly onFocusSelectButton?: () => void;

	private surfaceEl: HTMLDivElement | null = null;
	private cachedSurfaceRect: DOMRect | null = null;
	private pendingPointerClient: { x: number; y: number } | null = null;
	private dragRafId: number | null = null;
	private dragState: DragState | null = null;

	constructor(deps: CropInteractionControllerDeps = {}) {
		this.announce = deps.announce ?? announcePolite;
		this.requestFrame = deps.requestFrame ?? ((cb) => requestAnimationFrame(cb));
		this.cancelFrame = deps.cancelFrame ?? ((id) => cancelAnimationFrame(id));
		this.onFocusCropBox = deps.onFocusCropBox;
		this.onFocusSelectButton = deps.onFocusSelectButton;
	}

	private cancelPendingDragFrame(): void {
		if (this.dragRafId !== null) {
			this.cancelFrame(this.dragRafId);
			this.dragRafId = null;
		}
	}

	private releaseActivePointerCapture(pointerId: number): void {
		if (this.surfaceEl?.hasPointerCapture?.(pointerId)) {
			try {
				this.surfaceEl.releasePointerCapture(pointerId);
			} catch {
				// Ignore release errors in synthetic pointer tests
			}
		}
	}

	private cancelActiveDrag(): void {
		this.cancelPendingDragFrame();
		if (this.dragState) {
			this.releaseActivePointerCapture(this.dragState.pointerId);
			this.dragState = null;
		}
		this.pendingPointerClient = null;
	}

	reset = (): void => {
		this.cancelActiveDrag();
		this.crop = null;
	};

	refreshSurfaceRect = (): DOMRect | null => {
		if (!this.surfaceEl) {
			this.cachedSurfaceRect = null;
			return null;
		}
		const rect = this.surfaceEl.getBoundingClientRect();
		this.cachedSurfaceRect = rect.width > 0 && rect.height > 0 ? rect : null;
		return this.cachedSurfaceRect;
	};

	attachSurface = (el: HTMLDivElement): (() => void) => {
		this.surfaceEl = el;
		this.refreshSurfaceRect();

		el.addEventListener('pointerdown', this.handleSurfacePointerDown);
		el.addEventListener('pointermove', this.handlePointerMove);
		el.addEventListener('pointerup', this.handlePointerEnd);
		el.addEventListener('pointercancel', this.handlePointerEnd);

		const observer =
			typeof ResizeObserver !== 'undefined'
				? new ResizeObserver(() => {
						this.refreshSurfaceRect();
					})
				: null;
		observer?.observe(el);

		return () => {
			el.removeEventListener('pointerdown', this.handleSurfacePointerDown);
			el.removeEventListener('pointermove', this.handlePointerMove);
			el.removeEventListener('pointerup', this.handlePointerEnd);
			el.removeEventListener('pointercancel', this.handlePointerEnd);
			observer?.disconnect();
			this.cancelActiveDrag();
			if (this.surfaceEl === el) {
				this.surfaceEl = null;
			}
			this.cachedSurfaceRect = null;
		};
	};

	private applyDragPoint(pt: { x: number; y: number }): void {
		if (!this.dragState) return;
		const { mode, startX, startY, originRect } = this.dragState;

		if (mode === 'draw') {
			this.crop = drawCropRect(startX, startY, pt.x, pt.y);
			return;
		}

		if (mode === 'move') {
			this.crop = moveCropRect(originRect, pt.x - startX, pt.y - startY);
			return;
		}

		this.crop = resizeCropCorner(originRect, mode, pt.x, pt.y);
	}

	private flushPendingDragMove(): void {
		if (!this.dragState || !this.pendingPointerClient) return;
		const { x, y } = this.pendingPointerClient;
		this.pendingPointerClient = null;
		const rect = this.cachedSurfaceRect ?? this.dragState.surfaceRect;
		const pt = getNormalizedPointFromClient(x, y, rect);
		if (!pt) return;
		this.applyDragPoint(pt);
	}

	handleSurfacePointerDown = (e: PointerEvent): void => {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		const rect = this.refreshSurfaceRect();
		const pt = getNormalizedPointFromClient(e.clientX, e.clientY, rect);
		if (
			pt &&
			this.crop &&
			pt.x >= this.crop.x &&
			pt.x <= this.crop.x + this.crop.width &&
			pt.y >= this.crop.y &&
			pt.y <= this.crop.y + this.crop.height
		) {
			this.startInteraction('move', e, rect, pt);
			return;
		}
		this.startInteraction('draw', e, rect, pt);
	};

	startInteraction = (
		mode: CropDragMode,
		e: PointerEvent,
		precomputedRect?: DOMRect | null,
		precomputedPt?: { x: number; y: number } | null
	): void => {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		const rect = precomputedRect !== undefined ? precomputedRect : this.refreshSurfaceRect();
		const pt =
			precomputedPt !== undefined
				? precomputedPt
				: getNormalizedPointFromClient(e.clientX, e.clientY, rect);
		if (!rect || !pt || !this.surfaceEl) return;

		e.preventDefault();
		e.stopPropagation();
		try {
			this.surfaceEl.setPointerCapture(e.pointerId);
		} catch {
			// Ignore capture errors in synthetic pointer tests
		}

		this.cancelPendingDragFrame();
		this.pendingPointerClient = null;

		const originRect: NormalizedRect =
			mode === 'draw'
				? { x: pt.x, y: pt.y, width: 0, height: 0 }
				: (this.crop ?? { x: pt.x, y: pt.y, width: 0, height: 0 });

		this.dragState = {
			mode,
			pointerId: e.pointerId,
			startX: pt.x,
			startY: pt.y,
			originRect: { ...originRect },
			surfaceRect: rect
		};

		if (mode === 'draw') {
			this.crop = { x: pt.x, y: pt.y, width: 0, height: 0 };
		}
	};

	handlePointerMove = (e: PointerEvent): void => {
		if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;
		this.pendingPointerClient = { x: e.clientX, y: e.clientY };
		if (this.dragRafId === null) {
			this.dragRafId = this.requestFrame(() => {
				this.dragRafId = null;
				this.flushPendingDragMove();
			});
		}
	};

	handlePointerEnd = (e: PointerEvent): void => {
		if (!this.dragState || this.dragState.pointerId !== e.pointerId) return;
		const cancelled = e.type === 'pointercancel';
		this.cancelPendingDragFrame();
		if (!cancelled) {
			this.flushPendingDragMove();
		}
		this.releaseActivePointerCapture(e.pointerId);
		if (
			this.crop &&
			(this.crop.width < MIN_CROP_FRACTION || this.crop.height < MIN_CROP_FRACTION)
		) {
			this.crop = null;
		}
		this.dragState = null;
		this.pendingPointerClient = null;
	};

	private announceCropBounds(rect: NormalizedRect): void {
		const left = Math.round(rect.x * 100);
		const top = Math.round(rect.y * 100);
		const width = Math.round(rect.width * 100);
		const height = Math.round(rect.height * 100);
		this.announce(`Crop selection: left ${left}%, top ${top}%, width ${width}%, height ${height}%`);
	}

	selectCenterCrop = (focusBox: boolean): void => {
		this.crop = { ...DEFAULT_CROP_RECT };
		this.announceCropBounds(this.crop);
		if (focusBox) {
			this.onFocusCropBox?.();
		}
	};

	clearCrop = (focusSelectButton: boolean): void => {
		this.crop = null;
		this.announce('Crop cleared. Full image selected.');
		if (focusSelectButton) {
			this.onFocusSelectButton?.();
		}
	};

	handleCropBoxKeyDown = (e: KeyboardEvent): void => {
		if (e.target !== e.currentTarget || !this.crop) return;

		if (e.key === 'Backspace' || e.key === 'Delete') {
			e.preventDefault();
			this.clearCrop(true);
			return;
		}

		const step = e.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP_SMALL;
		let dx = 0;
		let dy = 0;
		if (e.key === 'ArrowLeft') dx = -step;
		else if (e.key === 'ArrowRight') dx = step;
		else if (e.key === 'ArrowUp') dy = -step;
		else if (e.key === 'ArrowDown') dy = step;
		else return;

		e.preventDefault();
		this.crop = moveCropRect(this.crop, dx, dy);
		this.announceCropBounds(this.crop);
	};

	handleCornerKeyDown = (corner: CornerMode, e: KeyboardEvent): void => {
		if (!this.crop) return;

		const step = e.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP_SMALL;
		let dx = 0;
		let dy = 0;
		if (e.key === 'ArrowLeft') dx = -step;
		else if (e.key === 'ArrowRight') dx = step;
		else if (e.key === 'ArrowUp') dy = -step;
		else if (e.key === 'ArrowDown') dy = step;
		else return;

		e.preventDefault();
		e.stopPropagation();

		const targetX =
			(corner === 'nw' || corner === 'sw' ? this.crop.x : this.crop.x + this.crop.width) + dx;
		const targetY =
			(corner === 'nw' || corner === 'ne' ? this.crop.y : this.crop.y + this.crop.height) + dy;
		this.crop = resizeCropCorner(this.crop, corner, targetX, targetY);
		this.announceCropBounds(this.crop);
	};

	handleEdgePercentInput = (field: CropEdgeField, e: Event): void => {
		if (!this.crop) return;
		const input = e.currentTarget as HTMLInputElement;
		const next = setCropEdgePercent(this.crop, field, input.valueAsNumber);
		if (next === this.crop) return;
		this.crop = next;
		this.announceCropBounds(this.crop);
	};
}
