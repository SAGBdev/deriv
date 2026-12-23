import { fitCameraToRects, screenToWorld } from '#lib/canvas/camera.ts';
import { placeTiledRect } from '#lib/canvas/geometry.ts';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import { MIN_CAPTURE_SIZE } from './types.ts';

export interface ViewportRect {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface ViewportCanvasLike {
	width: number;
	height: number;
	clientWidth: number;
	clientHeight: number;
	getBoundingClientRect: () => ViewportRect;
	getContext: (contextId: '2d') => CanvasRenderingContext2D | null;
}

export interface ResizeObserverLike<TCanvas = unknown> {
	observe: (target: TCanvas) => void;
	disconnect: () => void;
}

export interface CanvasViewportDependencies<
	TCanvas extends ViewportCanvasLike = HTMLCanvasElement
> {
	renderFrame: (
		ctx: CanvasRenderingContext2D,
		canvas: TCanvas,
		metrics: { dpr: number; viewportWidth: number; viewportHeight: number }
	) => boolean;
	onViewportResize?: (width: number, height: number) => void;
	createResizeObserver?: (callback: () => void) => ResizeObserverLike<TCanvas>;
	addWindowListener?: (
		type: 'scroll' | 'resize',
		listener: () => void,
		options?: AddEventListenerOptions
	) => void;
	removeWindowListener?: (
		type: 'scroll' | 'resize',
		listener: () => void,
		options?: EventListenerOptions
	) => void;
	getDevicePixelRatio?: () => number;
	getFallbackStageSize?: () => { width: number; height: number };
	requestFrame?: (cb: () => void) => void;
}

export class CanvasViewportAdapter<TCanvas extends ViewportCanvasLike = HTMLCanvasElement> {
	private canvasEl: TCanvas | null = null;
	private cachedCanvasRect: ViewportRect | null = null;
	private dpr = 1;
	private rafPending = false;
	viewportWidth = 0;
	viewportHeight = 0;

	private readonly deps: CanvasViewportDependencies<TCanvas>;

	constructor(deps: CanvasViewportDependencies<TCanvas>) {
		this.deps = deps;
	}

	get canvas(): TCanvas | null {
		return this.canvasEl;
	}

	hasCanvas(): boolean {
		return this.canvasEl !== null;
	}

	fitRects(rects: readonly Rect[]): Camera | null {
		if (!this.canvasEl || rects.length === 0) return null;
		return fitCameraToRects(rects, this.canvasEl.clientWidth, this.canvasEl.clientHeight);
	}

	isEventTargetCanvas(target: EventTarget | null): boolean {
		return this.canvasEl !== null && target === (this.canvasEl as unknown);
	}

	getStageSize(): { width: number; height: number } {
		const fallback = this.deps.getFallbackStageSize
			? this.deps.getFallbackStageSize()
			: {
					width: typeof window !== 'undefined' ? window.innerWidth : 0,
					height: typeof window !== 'undefined' ? window.innerHeight : 0
				};
		return {
			width: this.canvasEl?.clientWidth || fallback.width,
			height: this.canvasEl?.clientHeight || fallback.height
		};
	}

	invalidateCanvasRect = (): void => {
		this.cachedCanvasRect = null;
	};

	refreshCanvasRect(): void {
		this.cachedCanvasRect = this.canvasEl ? this.canvasEl.getBoundingClientRect() : null;
	}

	getCanvasRect(): ViewportRect {
		if (!this.cachedCanvasRect) {
			if (!this.canvasEl) {
				return { left: 0, top: 0, width: 0, height: 0 };
			}
			this.cachedCanvasRect = this.canvasEl.getBoundingClientRect();
		}
		return this.cachedCanvasRect;
	}

	scheduleRender = (): void => {
		if (this.rafPending) return;
		this.rafPending = true;
		const schedule =
			this.deps.requestFrame ??
			((cb: () => void) => {
				requestAnimationFrame(cb);
			});
		schedule(() => {
			this.rafPending = false;
			this.render();
		});
	};

	render(): void {
		if (!this.canvasEl) return;
		const ctx = this.canvasEl.getContext('2d');
		if (!ctx) return;

		const needsAnotherFrame = this.deps.renderFrame(ctx, this.canvasEl, {
			dpr: this.dpr,
			viewportWidth: this.viewportWidth,
			viewportHeight: this.viewportHeight
		});
		if (needsAnotherFrame) {
			this.scheduleRender();
		}
	}

	resizeCanvas(): void {
		if (!this.canvasEl) return;
		const rect = this.canvasEl.getBoundingClientRect();
		this.cachedCanvasRect = rect;
		this.viewportWidth = rect.width;
		this.viewportHeight = rect.height;
		this.deps.onViewportResize?.(rect.width, rect.height);
		this.dpr = this.deps.getDevicePixelRatio
			? this.deps.getDevicePixelRatio()
			: typeof window !== 'undefined'
				? window.devicePixelRatio || 1
				: 1;
		this.canvasEl.width = Math.max(1, Math.floor(rect.width * this.dpr));
		this.canvasEl.height = Math.max(1, Math.floor(rect.height * this.dpr));
		this.scheduleRender();
	}

	attachCanvas(
		node: TCanvas,
		hooks?: { onAttach?: () => void; onDetach?: () => void }
	): () => void {
		this.canvasEl = node;
		this.resizeCanvas();

		const observer: ResizeObserverLike<TCanvas> = this.deps.createResizeObserver
			? this.deps.createResizeObserver(() => this.resizeCanvas())
			: (() => {
					const ro = new ResizeObserver(() => this.resizeCanvas());
					return {
						observe: (target: TCanvas) => ro.observe(target as unknown as Element),
						disconnect: () => ro.disconnect()
					};
				})();
		observer.observe(node);

		const addListener =
			this.deps.addWindowListener ??
			((type, listener, options) => {
				if (typeof window !== 'undefined') {
					window.addEventListener(type, listener, options);
				}
			});
		const removeListener =
			this.deps.removeWindowListener ??
			((type, listener, options) => {
				if (typeof window !== 'undefined') {
					window.removeEventListener(type, listener, options);
				}
			});

		addListener('scroll', this.invalidateCanvasRect, { capture: true, passive: true });
		addListener('resize', this.invalidateCanvasRect, { capture: true, passive: true });
		hooks?.onAttach?.();

		return () => {
			hooks?.onDetach?.();
			observer.disconnect();
			removeListener('scroll', this.invalidateCanvasRect, { capture: true });
			removeListener('resize', this.invalidateCanvasRect, { capture: true });
			if (this.canvasEl === node) {
				this.canvasEl = null;
				this.cachedCanvasRect = null;
			}
		};
	}
}

export function getViewportCenter(viewport: {
	getStageSize?: () => { width: number; height: number };
	getCanvasRect: () => ViewportRect;
}): { x: number; y: number; width: number; height: number } {
	const size = viewport.getStageSize?.();
	const rect = viewport.getCanvasRect();
	const width = size && size.width > 0 ? size.width : rect.width > 0 ? rect.width : 800;
	const height = size && size.height > 0 ? size.height : rect.height > 0 ? rect.height : 600;
	return { x: width / 2, y: height / 2, width, height };
}

export function fitImageSizeToViewport(
	imageSize: { width: number; height: number },
	stageSize: { width: number; height: number },
	camera: Camera
): { width: number; height: number } {
	const scale = Math.min(
		1,
		(stageSize.width * 0.65) / camera.zoom / imageSize.width,
		(stageSize.height * 0.55) / camera.zoom / imageSize.height
	);
	return {
		width: Math.max(MIN_CAPTURE_SIZE, imageSize.width * scale),
		height: Math.max(MIN_CAPTURE_SIZE, imageSize.height * scale)
	};
}

export function computeViewportTiledRect(
	itemSize: { width: number; height: number },
	stageSize: { width: number; height: number },
	camera: Camera,
	existingRects: readonly Rect[],
	anchorWorld?: { x: number; y: number }
): Rect {
	const anchor = anchorWorld ?? screenToWorld(stageSize.width / 2, stageSize.height / 2, camera);
	const origin = screenToWorld(0, 0, camera);
	return placeTiledRect(
		anchor,
		itemSize.width,
		itemSize.height,
		existingRects,
		{
			x: origin.x,
			y: origin.y,
			width: stageSize.width / camera.zoom,
			height: stageSize.height / camera.zoom
		},
		24 / camera.zoom
	);
}
