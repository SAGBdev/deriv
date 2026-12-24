import { applyCameraTransform, screenToWorld } from '#lib/canvas/camera.ts';
import { isImageSurfaceReady } from '#lib/canvas/export.ts';
import { rectsIntersect } from '#lib/canvas/geometry.ts';
import { drawStroke } from '#lib/canvas/stroke-renderer.ts';
import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import type { CanvasImage, CaptureGroup, ShrinkAnim } from './types.ts';

interface CachedCanvasTheme {
	resolvedTheme: 'light' | 'dark';
	bgColor: string;
	fgColor: string;
	dotColor: string;
	selectionStroke: string;
	selectionFill: string;
	captureRadiusPx: number;
	inkOverride: string | undefined;
}

const canvasThemeCache = new WeakMap<HTMLCanvasElement, CachedCanvasTheme>();

function resolveCssColor(value: string, fallback: string): string {
	const trimmed = value.trim();
	if (
		!trimmed ||
		trimmed.startsWith('light-dark(') ||
		trimmed.startsWith('var(') ||
		trimmed.startsWith('color-mix(')
	) {
		return fallback;
	}
	return trimmed;
}

function resolveCanvasTheme(
	canvasEl: HTMLCanvasElement,
	resolvedTheme: 'light' | 'dark'
): CachedCanvasTheme {
	const cached = canvasThemeCache.get(canvasEl);
	if (cached && cached.resolvedTheme === resolvedTheme) {
		return cached;
	}

	const isDark = resolvedTheme === 'dark';
	// Read typed @property <color> custom properties (Canvas2D cannot parse raw light-dark()/color-mix())
	const styles = getComputedStyle(canvasEl);
	const bgColor = styles.backgroundColor || (isDark ? '#111110' : '#f4f3f1');
	const fgColor = styles.color || (isDark ? '#e8e6e2' : '#171614');
	const dotColor = resolveCssColor(
		styles.getPropertyValue('--canvas-dot-color'),
		isDark ? 'rgba(193, 190, 184, 0.2)' : 'rgba(69, 67, 63, 0.24)'
	);
	const selectionStroke = resolveCssColor(
		styles.getPropertyValue('--canvas-selection-stroke'),
		isDark ? '#6dcce0' : '#0b6884'
	);
	const selectionFill = resolveCssColor(
		styles.getPropertyValue('--canvas-selection-fill'),
		'rgba(109, 204, 224, 0.12)'
	);
	const captureRadiusPx = parseFloat(styles.getPropertyValue('--md-sys-shape-corner-medium')) || 12;
	const inkOverride = isDark ? fgColor : undefined;

	const entry: CachedCanvasTheme = {
		resolvedTheme,
		bgColor,
		fgColor,
		dotColor,
		selectionStroke,
		selectionFill,
		captureRadiusPx,
		inkOverride
	};
	canvasThemeCache.set(canvasEl, entry);
	return entry;
}

interface CachedDotTile {
	dotColor: string;
	tilePx: number;
	radiusPx: number;
	canvas: HTMLCanvasElement | OffscreenCanvas;
}

interface CachedDotPattern {
	dotColor: string;
	tilePx: number;
	radiusPx: number;
	pattern: CanvasPattern;
}

let cachedDotTile: CachedDotTile | null = null;
const dotPatternCache = new WeakMap<CanvasRenderingContext2D, CachedDotPattern>();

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

function buildBackdropCacheKey(
	canvasEl: HTMLCanvasElement,
	params: RenderWorkspaceParams,
	excludedStrokeIds: ReadonlySet<string> | null,
	excludedImageIds: ReadonlySet<string> | null
): BackdropCacheKey {
	const { camera, dpr, viewportWidth, viewportHeight, resolvedTheme, images, baseSceneVersion } =
		params;
	return {
		width: canvasEl.width,
		height: canvasEl.height,
		viewportWidth,
		viewportHeight,
		dpr,
		cameraX: camera.x,
		cameraY: camera.y,
		cameraZoom: camera.zoom,
		resolvedTheme,
		images,
		imagesLength: images.length,
		excludedStrokeIds,
		excludedImageIds,
		baseSceneVersion
	};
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

const backdropCache = new WeakMap<HTMLCanvasElement, CachedBackdrop>();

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

function getOrCreateDotTile(
	dotColor: string,
	tilePx: number,
	radiusPx: number
): HTMLCanvasElement | OffscreenCanvas | null {
	if (
		cachedDotTile &&
		cachedDotTile.dotColor === dotColor &&
		cachedDotTile.tilePx === tilePx &&
		cachedDotTile.radiusPx === radiusPx
	) {
		return cachedDotTile.canvas;
	}

	let tileCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
	if (typeof OffscreenCanvas !== 'undefined') {
		tileCanvas = new OffscreenCanvas(tilePx, tilePx);
	} else if (typeof document !== 'undefined') {
		const el = document.createElement('canvas');
		el.width = tilePx;
		el.height = tilePx;
		tileCanvas = el;
	}
	if (!tileCanvas) return null;

	const tileCtx = tileCanvas.getContext('2d');
	if (!tileCtx) return null;

	tileCtx.clearRect(0, 0, tilePx, tilePx);
	tileCtx.fillStyle = dotColor;
	tileCtx.beginPath();
	tileCtx.arc(tilePx / 2, tilePx / 2, radiusPx, 0, Math.PI * 2);
	tileCtx.fill();

	cachedDotTile = { dotColor, tilePx, radiusPx, canvas: tileCanvas };
	return tileCanvas;
}

function getOrCreateDotPattern(
	ctx: CanvasRenderingContext2D,
	dotColor: string,
	tilePx: number,
	radiusPx: number
): CanvasPattern | null {
	if (typeof ctx.createPattern !== 'function' || typeof DOMMatrix === 'undefined') {
		return null;
	}

	const cached = dotPatternCache.get(ctx);
	if (
		cached &&
		cached.dotColor === dotColor &&
		cached.tilePx === tilePx &&
		cached.radiusPx === radiusPx
	) {
		return cached.pattern;
	}

	const tileCanvas = getOrCreateDotTile(dotColor, tilePx, radiusPx);
	if (!tileCanvas) return null;

	const pattern = ctx.createPattern(tileCanvas, 'repeat');
	if (!pattern || typeof pattern.setTransform !== 'function') {
		return null;
	}

	dotPatternCache.set(ctx, { dotColor, tilePx, radiusPx, pattern });
	return pattern;
}

export interface RenderWorkspaceParams {
	camera: Camera;
	dpr: number;
	viewportWidth: number;
	viewportHeight: number;
	resolvedTheme: 'light' | 'dark';
	strokes: readonly Stroke[];
	activeStroke: Stroke | null;
	images: readonly CanvasImage[];
	selectedImageSet: ReadonlySet<string>;
	hoveredImageId: string | null;
	captureGroups: readonly CaptureGroup[];
	selectedCaptureSet: ReadonlySet<string>;
	openCaptureSet?: ReadonlySet<string>;
	hoveredCaptureId: string | null;
	shrinkAnims: Readonly<Record<string, ShrinkAnim | undefined>>;
	selectionRect: Rect | null;
	draggedStrokeOffset?: {
		strokeIds: ReadonlySet<string>;
		dx: number;
		dy: number;
	} | null;
	draggedImageOffset?: {
		imageIds: ReadonlySet<string>;
		dx: number;
		dy: number;
	} | null;
	baseSceneVersion?: number;
	now?: number;
}

export function drawDotGrid(
	ctx: CanvasRenderingContext2D,
	camera: Camera,
	viewportWidth: number,
	viewportHeight: number,
	dotColor: string,
	dpr?: number
): void {
	const spacing = 28;
	const scaledSpacing = spacing * camera.zoom;
	if (scaledSpacing < 10) return;

	const topLeft = screenToWorld(0, 0, camera);
	const bottomRight = screenToWorld(viewportWidth, viewportHeight, camera);

	let effectiveDpr = dpr;
	if (effectiveDpr === undefined) {
		const transformScale =
			typeof ctx.getTransform === 'function' ? ctx.getTransform().a : camera.zoom;
		const derived = camera.zoom > 0 ? transformScale / camera.zoom : 1;
		effectiveDpr = Number.isFinite(derived) && derived > 0 ? derived : 1;
	}

	const tilePx = Math.max(1, Math.round(scaledSpacing * effectiveDpr));
	const radiusPx = 1.05 * effectiveDpr;
	const pattern = getOrCreateDotPattern(ctx, dotColor, tilePx, radiusPx);

	if (pattern) {
		const scale = spacing / tilePx;
		pattern.setTransform(new DOMMatrix().translate(-spacing / 2, -spacing / 2).scale(scale));
		ctx.fillStyle = pattern;
		ctx.fillRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
		return;
	}

	// Fallback for headless test mocks without OffscreenCanvas/createPattern/DOMMatrix
	const startX = Math.floor(topLeft.x / spacing) * spacing;
	const endX = Math.ceil(bottomRight.x / spacing) * spacing;
	const startY = Math.floor(topLeft.y / spacing) * spacing;
	const endY = Math.ceil(bottomRight.y / spacing) * spacing;

	ctx.fillStyle = dotColor;
	const radius = 1.05 / camera.zoom;

	ctx.beginPath();
	for (let x = startX; x <= endX; x += spacing) {
		for (let y = startY; y <= endY; y += spacing) {
			ctx.moveTo(x + radius, y);
			ctx.arc(x, y, radius, 0, Math.PI * 2);
		}
	}
	ctx.fill();
}

function drawCanvasImage(
	ctx: CanvasRenderingContext2D,
	img: CanvasImage,
	captureRadiusWorld: number,
	borderColor: string,
	zoom: number
): void {
	const { rect } = img;
	const r = Math.min(captureRadiusWorld, rect.width / 2, rect.height / 2);

	if (isImageSurfaceReady(img.canvas)) {
		ctx.save();
		ctx.beginPath();
		ctx.roundRect(rect.x, rect.y, rect.width, rect.height, r);
		ctx.clip();
		ctx.drawImage(img.canvas, rect.x, rect.y, rect.width, rect.height);
		ctx.restore();
	}

	ctx.save();
	ctx.strokeStyle = borderColor;
	ctx.lineWidth = 1 / zoom;
	ctx.beginPath();
	ctx.roundRect(rect.x, rect.y, rect.width, rect.height, r);
	ctx.stroke();
	ctx.restore();
}

function renderBaseLayer(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	theme: CachedCanvasTheme,
	params: RenderWorkspaceParams,
	viewportWorldRect: Rect | null,
	excludedStrokeIds: ReadonlySet<string> | null,
	excludedImageIds: ReadonlySet<string> | null
): void {
	const { camera, dpr, viewportWidth, viewportHeight, resolvedTheme, strokes, images } = params;
	const isDark = resolvedTheme === 'dark';
	const { bgColor, dotColor, captureRadiusPx, inkOverride } = theme;
	const captureRadiusWorld = captureRadiusPx / camera.zoom;

	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = bgColor;
	ctx.fillRect(0, 0, width, height);

	applyCameraTransform(ctx, camera, dpr);
	drawDotGrid(ctx, camera, viewportWidth, viewportHeight, dotColor, dpr);

	const imageBorderColor = isDark ? 'rgba(232, 230, 226, 0.16)' : 'rgba(23, 22, 20, 0.14)';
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

/**
 * Renders the workspace canvas (background, dot grid, strokes, capture boxes, and selection rect).
 * Returns true if any shrink animation is still in progress and needs another frame.
 */
export function renderWorkspaceCanvas(
	ctx: CanvasRenderingContext2D,
	canvasEl: HTMLCanvasElement,
	params: RenderWorkspaceParams
): boolean {
	const {
		camera,
		dpr,
		viewportWidth,
		viewportHeight,
		resolvedTheme,
		strokes,
		activeStroke,
		images,
		selectedImageSet,
		hoveredImageId,
		captureGroups,
		selectedCaptureSet,
		openCaptureSet,
		hoveredCaptureId,
		shrinkAnims,
		selectionRect,
		draggedStrokeOffset = null,
		draggedImageOffset = null,
		baseSceneVersion
	} = params;

	const theme = resolveCanvasTheme(canvasEl, resolvedTheme);
	const { selectionStroke, selectionFill, captureRadiusPx, inkOverride } = theme;
	const captureRadiusWorld = captureRadiusPx / camera.zoom;

	const canCull = viewportWidth > 0 && viewportHeight > 0;
	let viewportWorldRect: Rect | null = null;
	if (canCull) {
		const topLeft = screenToWorld(0, 0, camera);
		const bottomRight = screenToWorld(viewportWidth, viewportHeight, camera);
		viewportWorldRect = {
			x: topLeft.x,
			y: topLeft.y,
			width: bottomRight.x - topLeft.x,
			height: bottomRight.y - topLeft.y
		};
	}

	const hasActiveStrokeDrag =
		draggedStrokeOffset !== null &&
		draggedStrokeOffset.strokeIds.size > 0 &&
		(draggedStrokeOffset.dx !== 0 || draggedStrokeOffset.dy !== 0);
	const hasActiveImageDrag =
		draggedImageOffset !== null &&
		draggedImageOffset.imageIds.size > 0 &&
		(draggedImageOffset.dx !== 0 || draggedImageOffset.dy !== 0);

	const excludedStrokeIds = hasActiveStrokeDrag ? draggedStrokeOffset.strokeIds : null;
	const excludedImageIds = hasActiveImageDrag ? draggedImageOffset.imageIds : null;

	const existing = backdropCache.get(canvasEl);
	const nextKey = buildBackdropCacheKey(canvasEl, params, excludedStrokeIds, excludedImageIds);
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
					(!excludedStrokeIds || !excludedStrokeIds.has(stroke.id)) &&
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
			renderBaseLayer(
				backdropCtx,
				nextKey.width,
				nextKey.height,
				theme,
				params,
				viewportWorldRect,
				excludedStrokeIds,
				excludedImageIds
			);
			backdropCache.set(canvasEl, {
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
		renderBaseLayer(
			ctx,
			canvasEl.width,
			canvasEl.height,
			theme,
			params,
			viewportWorldRect,
			excludedStrokeIds,
			excludedImageIds
		);
	}

	const imageBorderColor =
		resolvedTheme === 'dark' ? 'rgba(232, 230, 226, 0.16)' : 'rgba(23, 22, 20, 0.14)';

	if (hasActiveImageDrag) {
		const { imageIds, dx, dy } = draggedImageOffset;
		const draggedViewportRect: Rect | null = viewportWorldRect
			? {
					x: viewportWorldRect.x - dx,
					y: viewportWorldRect.y - dy,
					width: viewportWorldRect.width,
					height: viewportWorldRect.height
				}
			: null;
		let translated = false;
		for (const img of images) {
			if (!imageIds.has(img.id)) continue;
			const { rect } = img;
			if (rect.width <= 0 || rect.height <= 0) continue;
			if (draggedViewportRect && !rectsIntersect(rect, draggedViewportRect)) continue;
			if (!translated) {
				ctx.save();
				ctx.translate(dx, dy);
				translated = true;
			}
			drawCanvasImage(ctx, img, captureRadiusWorld, imageBorderColor, camera.zoom);
		}
		if (translated) {
			ctx.restore();
		}
	}

	if (hasActiveStrokeDrag) {
		const { strokeIds, dx, dy } = draggedStrokeOffset;
		const draggedViewportRect: Rect | null = viewportWorldRect
			? {
					x: viewportWorldRect.x - dx,
					y: viewportWorldRect.y - dy,
					width: viewportWorldRect.width,
					height: viewportWorldRect.height
				}
			: null;
		let translated = false;
		for (const stroke of strokes) {
			if (!strokeIds.has(stroke.id)) continue;
			if (draggedViewportRect && !rectsIntersect(stroke.bounds, draggedViewportRect)) continue;
			if (!translated) {
				ctx.save();
				ctx.translate(dx, dy);
				translated = true;
			}
			drawStroke(ctx, stroke, inkOverride);
		}
		if (translated) {
			ctx.restore();
		}
	}

	if (selectedImageSet.size > 0 || hoveredImageId !== null) {
		for (const img of images) {
			const isSelected = selectedImageSet.has(img.id);
			const isHovered = img.id === hoveredImageId && !isSelected;
			if (!isSelected && !isHovered) continue;
			const { rect } = img;
			if (rect.width <= 0 || rect.height <= 0) continue;
			const isDragged = hasActiveImageDrag && draggedImageOffset.imageIds.has(img.id);
			const drawRect = isDragged
				? {
						x: rect.x + draggedImageOffset.dx,
						y: rect.y + draggedImageOffset.dy,
						width: rect.width,
						height: rect.height
					}
				: rect;
			if (viewportWorldRect && !rectsIntersect(drawRect, viewportWorldRect)) continue;
			const r = Math.min(captureRadiusWorld, drawRect.width / 2, drawRect.height / 2);
			ctx.save();
			ctx.strokeStyle = selectionStroke;
			ctx.lineWidth = (isSelected ? 2.4 : 2) / camera.zoom;
			ctx.beginPath();
			ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
			ctx.stroke();
			ctx.restore();
		}
	}
	if (activeStroke) {
		drawStroke(ctx, activeStroke, inkOverride, { incremental: true });
	}

	let needsAnotherFrame = false;
	const now = params.now ?? performance.now();

	const captureMargin = 26 / camera.zoom;
	const captureViewportRect: Rect | null = viewportWorldRect
		? {
				x: viewportWorldRect.x - captureMargin,
				y: viewportWorldRect.y - captureMargin,
				width: viewportWorldRect.width + captureMargin * 2,
				height: viewportWorldRect.height + captureMargin * 2
			}
		: null;

	for (const group of captureGroups) {
		let drawRect = group.rect;
		const anim = shrinkAnims[group.id];
		if (anim) {
			const rawT = Math.min(1, (now - anim.start) / anim.duration);
			const t = 1 - Math.pow(1 - rawT, 3);
			drawRect = {
				x: anim.from.x + (anim.to.x - anim.from.x) * t,
				y: anim.from.y + (anim.to.y - anim.from.y) * t,
				width: anim.from.width + (anim.to.width - anim.from.width) * t,
				height: anim.from.height + (anim.to.height - anim.from.height) * t
			};
			if (rawT >= 1) {
				drawRect = group.rect;
			} else {
				needsAnotherFrame = true;
			}
		}

		if (drawRect.width > 0 && drawRect.height > 0) {
			if (captureViewportRect && !rectsIntersect(drawRect, captureViewportRect)) continue;
			const isSelected = selectedCaptureSet.has(group.id);
			const isHovered = group.id === hoveredCaptureId && !isSelected;
			const r = Math.min(captureRadiusWorld, drawRect.width / 2, drawRect.height / 2);

			if (isSelected || isHovered) {
				ctx.save();
				ctx.fillStyle = selectionFill;
				ctx.beginPath();
				ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
				ctx.fill();
				ctx.restore();
			}

			const solidBorder = isSelected || isHovered;

			ctx.save();
			ctx.strokeStyle = selectionStroke;
			ctx.lineWidth =
				(isSelected ? 2.4 : isHovered ? 2 : openCaptureSet?.has(group.id) ? 1.8 : 1.35) /
				camera.zoom;
			ctx.setLineDash(solidBorder ? [] : [6 / camera.zoom, 4 / camera.zoom]);
			ctx.beginPath();
			ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
			ctx.stroke();
			ctx.restore();
		}
	}

	if (selectionRect && selectionRect.width > 0 && selectionRect.height > 0) {
		const r = Math.min(captureRadiusWorld, selectionRect.width / 2, selectionRect.height / 2);
		ctx.save();
		ctx.fillStyle = selectionFill;
		ctx.strokeStyle = selectionStroke;
		ctx.lineWidth = 1.5 / camera.zoom;
		ctx.setLineDash([6 / camera.zoom, 4 / camera.zoom]);
		ctx.beginPath();
		ctx.roundRect(selectionRect.x, selectionRect.y, selectionRect.width, selectionRect.height, r);
		ctx.fill();
		ctx.stroke();
		ctx.restore();
	}

	return needsAnotherFrame;
}
