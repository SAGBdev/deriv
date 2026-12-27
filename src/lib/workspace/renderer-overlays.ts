import { isImageSurfaceReady } from '#lib/canvas/export.ts';
import { rectsIntersect } from '#lib/canvas/geometry.ts';
import { drawStroke } from '#lib/canvas/stroke-renderer.ts';
import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import type { CachedCanvasTheme } from './renderer-theme.ts';
import type { CanvasImage, CaptureGroup, ShrinkAnim } from './types.ts';

export function drawCanvasImage(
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

export interface OverlayRenderInput {
	camera: Camera;
	theme: CachedCanvasTheme;
	viewportWorldRect: Rect | null;
	strokes: readonly Stroke[];
	images: readonly CanvasImage[];
	captureGroups: readonly CaptureGroup[];
	selectedImageSet: ReadonlySet<string>;
	hoveredImageId: string | null;
	selectedCaptureSet: ReadonlySet<string>;
	openCaptureSet?: ReadonlySet<string>;
	hoveredCaptureId: string | null;
	activeStroke: Stroke | null;
	shrinkAnims: Readonly<Record<string, ShrinkAnim | undefined>>;
	selectionRect: Rect | null;
	draggedStrokeOffset: { strokeIds: ReadonlySet<string>; dx: number; dy: number } | null;
	draggedImageOffset: { imageIds: ReadonlySet<string>; dx: number; dy: number } | null;
	hasActiveStrokeDrag: boolean;
	hasActiveImageDrag: boolean;
	now: number;
}

/**
 * Draws dragged entities, selection/hover outlines, active incremental stroke,
 * capture boxes (with shrink animations), and marquee selection rect.
 * Returns true if any shrink animation is still in progress.
 */
export function renderForegroundOverlays(
	ctx: CanvasRenderingContext2D,
	input: OverlayRenderInput
): boolean {
	const {
		camera,
		theme,
		viewportWorldRect,
		strokes,
		images,
		captureGroups,
		selectedImageSet,
		hoveredImageId,
		selectedCaptureSet,
		openCaptureSet,
		hoveredCaptureId,
		activeStroke,
		shrinkAnims,
		selectionRect,
		draggedStrokeOffset,
		draggedImageOffset,
		hasActiveStrokeDrag,
		hasActiveImageDrag,
		now
	} = input;

	const { selectionStroke, selectionFill, imageBorderColor, captureRadiusPx, inkOverride } = theme;
	const captureRadiusWorld = captureRadiusPx / camera.zoom;

	if (hasActiveImageDrag && draggedImageOffset) {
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

	if (hasActiveStrokeDrag && draggedStrokeOffset) {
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
			const isDragged = hasActiveImageDrag && draggedImageOffset?.imageIds.has(img.id);
			const drawRect =
				isDragged && draggedImageOffset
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
