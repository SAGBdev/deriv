import { applyCameraTransform } from '#lib/canvas/camera.ts';
import { rectsIntersect } from '#lib/canvas/geometry.ts';
import { drawStroke } from '#lib/canvas/stroke-renderer.ts';
import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import type { DotGridRenderer } from './renderer-dot-grid.ts';
import { drawCanvasImage } from './renderer-overlays.ts';
import type { CachedCanvasTheme } from './renderer-theme.ts';
import type { CanvasImage } from './types.ts';

interface BackdropCacheKey {
	width: number;
	height: number;
	viewportWidth: number;
	viewportHeight: number;
	dpr: number;
	cameraX: number;
	cameraY: number;
	cameraZoom: number;
	resolvedTheme: 'light' | 'dark';
	images: readonly CanvasImage[];
	imagesLength: number;
	excludedStrokeIds: ReadonlySet<string> | null;
	excludedImageIds: ReadonlySet<string> | null;
	baseSceneVersion: number | undefined;
}

interface CachedBackdrop {
	canvas: HTMLCanvasElement | OffscreenCanvas;
	key: BackdropCacheKey;
	strokes: readonly Stroke[];
	strokesLength: number;
	strokesSnapshot: Stroke[] | null;
}

export interface BackdropRenderRequest {
	canvasEl: HTMLCanvasElement;
	camera: Camera;
	dpr: number;
	viewportWidth: number;
	viewportHeight: number;
	resolvedTheme: 'light' | 'dark';
	theme: CachedCanvasTheme;
	strokes: readonly Stroke[];
	images: readonly CanvasImage[];
	baseSceneVersion: number | undefined;
	viewportWorldRect: Rect | null;
	excludedStrokeIds: ReadonlySet<string> | null;
	excludedImageIds: ReadonlySet<string> | null;
}

function setsEqual(a: ReadonlySet<string> | null, b: ReadonlySet<string> | null): boolean {
	if (a === b) return true;
	if (!a || !b || a.size !== b.size) return false;
	for (const id of a) {
		if (!b.has(id)) return false;
	}
	return true;
}

function backdropKeyMatches(a: BackdropCacheKey, b: BackdropCacheKey): boolean {
	const imagesMatch =
		(a.imagesLength === 0 && b.imagesLength === 0) ||
		(a.images === b.images && a.imagesLength === b.imagesLength);
	return (
		imagesMatch &&
		a.width === b.width &&
		a.height === b.height &&
		a.viewportWidth === b.viewportWidth &&
		a.viewportHeight === b.viewportHeight &&
		a.dpr === b.dpr &&
		a.cameraX === b.cameraX &&
		a.cameraY === b.cameraY &&
		a.cameraZoom === b.cameraZoom &&
		a.resolvedTheme === b.resolvedTheme &&
		a.baseSceneVersion === b.baseSceneVersion &&
		setsEqual(a.excludedStrokeIds, b.excludedStrokeIds) &&
		setsEqual(a.excludedImageIds, b.excludedImageIds)
	);
}

function strokesMatchPrefix(
	strokes: readonly Stroke[],
	snapshot: readonly Stroke[] | null,
	count: number
): boolean {
	if (!snapshot || snapshot.length < count || strokes.length < count) {
		return false;
	}
	for (let i = 0; i < count; i++) {
		if (strokes[i] !== snapshot[i]) {
			return false;
		}
	}
	return true;
}

function resolveBackdropAction(
	existing: CachedBackdrop | undefined,
	nextKey: BackdropCacheKey,
	strokes: readonly Stroke[]
): 'reuse' | 'append' | 'rebuild' {
	if (
		!existing ||
		!backdropKeyMatches(existing.key, nextKey) ||
		strokes.length < existing.strokesLength
	) {
		return 'rebuild';
	}
	const prefixMatches =
		(nextKey.baseSceneVersion !== undefined && existing.strokes === strokes) ||
		strokesMatchPrefix(strokes, existing.strokesSnapshot, existing.strokesLength);
	if (!prefixMatches) {
		return 'rebuild';
	}
	return strokes.length === existing.strokesLength ? 'reuse' : 'append';
}

function createBackdropCanvas(
	width: number,
	height: number
): HTMLCanvasElement | OffscreenCanvas | null {
	if (width <= 0 || height <= 0) return null;
	if (typeof OffscreenCanvas !== 'undefined') {
		return new OffscreenCanvas(width, height);
	}
	if (typeof document !== 'undefined') {
		const el = document.createElement('canvas');
		el.width = width;
		el.height = height;
		return el;
	}
	return null;
}

export class BackdropCache {
	private cache = new WeakMap<HTMLCanvasElement, CachedBackdrop>();
	private ownedCanvases = new Set<HTMLCanvasElement | OffscreenCanvas>();
	private readonly dotGrid: DotGridRenderer;

	constructor(dotGrid: DotGridRenderer) {
		this.dotGrid = dotGrid;
	}

	private renderBaseLayer(
		ctx: CanvasRenderingContext2D,
		width: number,
		height: number,
		req: BackdropRenderRequest
	): void {
		const {
			camera,
			dpr,
			viewportWidth,
			viewportHeight,
			theme,
			strokes,
			images,
			viewportWorldRect,
			excludedStrokeIds,
			excludedImageIds
		} = req;
		const { bgColor, dotColor, imageBorderColor, captureRadiusPx, inkOverride } = theme;
		const captureRadiusWorld = captureRadiusPx / camera.zoom;

		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = bgColor;
		ctx.fillRect(0, 0, width, height);

		applyCameraTransform(ctx, camera, dpr);
		this.dotGrid.draw(ctx, camera, viewportWidth, viewportHeight, dotColor, dpr);

		for (const img of images) {
			if (excludedImageIds?.has(img.id)) continue;
			const { rect } = img;
			if (rect.width <= 0 || rect.height <= 0) continue;
			if (viewportWorldRect && !rectsIntersect(rect, viewportWorldRect)) continue;
			drawCanvasImage(ctx, img, captureRadiusWorld, imageBorderColor, camera.zoom);
		}

		for (const stroke of strokes) {
			if (excludedStrokeIds?.has(stroke.id)) continue;
			if (viewportWorldRect && !rectsIntersect(stroke.bounds, viewportWorldRect)) continue;
			drawStroke(ctx, stroke, inkOverride);
		}
	}

	drawBase(ctx: CanvasRenderingContext2D, req: BackdropRenderRequest): void {
		const { canvasEl, camera, dpr, strokes, baseSceneVersion, viewportWorldRect } = req;
		const { inkOverride } = req.theme;

		const nextKey: BackdropCacheKey = {
			width: canvasEl.width,
			height: canvasEl.height,
			viewportWidth: req.viewportWidth,
			viewportHeight: req.viewportHeight,
			dpr,
			cameraX: camera.x,
			cameraY: camera.y,
			cameraZoom: camera.zoom,
			resolvedTheme: req.resolvedTheme,
			images: req.images,
			imagesLength: req.images.length,
			excludedStrokeIds: req.excludedStrokeIds,
			excludedImageIds: req.excludedImageIds,
			baseSceneVersion
		};

		const existing = this.cache.get(canvasEl);
		const action = resolveBackdropAction(existing, nextKey, strokes);
		let backdropCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;

		if (action === 'reuse' && existing) {
			backdropCanvas = existing.canvas;
		} else if (action === 'append' && existing) {
			const backdropCtx = existing.canvas.getContext('2d') as CanvasRenderingContext2D | null;
			if (backdropCtx) {
				applyCameraTransform(backdropCtx, camera, dpr);
				for (let i = existing.strokesLength; i < strokes.length; i++) {
					const stroke = strokes[i];
					if (
						(!req.excludedStrokeIds || !req.excludedStrokeIds.has(stroke.id)) &&
						(!viewportWorldRect || rectsIntersect(stroke.bounds, viewportWorldRect))
					) {
						drawStroke(backdropCtx, stroke, inkOverride);
					}
					if (existing.strokesSnapshot) {
						existing.strokesSnapshot.push(stroke);
					}
				}
				existing.strokes = strokes;
				existing.strokesLength = strokes.length;
				backdropCanvas = existing.canvas;
			}
		}

		if (!backdropCanvas) {
			const candidate =
				existing && existing.key.width === nextKey.width && existing.key.height === nextKey.height
					? existing.canvas
					: createBackdropCanvas(nextKey.width, nextKey.height);
			const backdropCtx = candidate?.getContext('2d') as CanvasRenderingContext2D | null;
			if (candidate && backdropCtx) {
				if (existing && existing.canvas !== candidate) {
					existing.canvas.width = 0;
					existing.canvas.height = 0;
					this.ownedCanvases.delete(existing.canvas);
				}
				this.ownedCanvases.add(candidate);
				this.renderBaseLayer(backdropCtx, nextKey.width, nextKey.height, req);
				this.cache.set(canvasEl, {
					canvas: candidate,
					key: nextKey,
					strokes,
					strokesLength: strokes.length,
					strokesSnapshot: baseSceneVersion === undefined ? strokes.slice() : null
				});
				backdropCanvas = candidate;
			}
		}

		if (backdropCanvas) {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.drawImage(backdropCanvas, 0, 0);
			applyCameraTransform(ctx, camera, dpr);
		} else {
			this.renderBaseLayer(ctx, canvasEl.width, canvasEl.height, req);
		}
	}

	reset(): void {
		for (const canvas of this.ownedCanvases) {
			canvas.width = 0;
			canvas.height = 0;
		}
		this.ownedCanvases.clear();
		this.cache = new WeakMap<HTMLCanvasElement, CachedBackdrop>();
	}

	dispose(): void {
		this.reset();
	}
}
