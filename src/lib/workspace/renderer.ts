import { applyCameraTransform, drawStroke, screenToWorld } from '#lib/canvas/camera.ts';
import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import type { CanvasImage, CaptureGroup, ShrinkAnim } from './types.ts';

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
	hoveredCaptureId: string | null;
	shrinkAnims: Record<string, ShrinkAnim | undefined>;
	selectionRect: Rect | null;
}

export function drawDotGrid(
	ctx: CanvasRenderingContext2D,
	camera: Camera,
	viewportWidth: number,
	viewportHeight: number,
	dotColor: string
): void {
	const spacing = 28;
	const scaledSpacing = spacing * camera.zoom;
	if (scaledSpacing < 10) return;

	const topLeft = screenToWorld(0, 0, camera);
	const bottomRight = screenToWorld(viewportWidth, viewportHeight, camera);

	const startX = Math.floor(topLeft.x / spacing) * spacing;
	const endX = Math.ceil(bottomRight.x / spacing) * spacing;
	const startY = Math.floor(topLeft.y / spacing) * spacing;
	const endY = Math.ceil(bottomRight.y / spacing) * spacing;

	ctx.fillStyle = dotColor;
	const radius = 1.05 / camera.zoom;

	for (let x = startX; x <= endX; x += spacing) {
		for (let y = startY; y <= endY; y += spacing) {
			ctx.beginPath();
			ctx.arc(x, y, radius, 0, Math.PI * 2);
			ctx.fill();
		}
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
		hoveredCaptureId,
		shrinkAnims,
		selectionRect
	} = params;

	const isDark = resolvedTheme === 'dark';
	// Read resolved CSS color properties (Canvas2D cannot parse raw light-dark() custom properties)
	const styles = getComputedStyle(canvasEl);
	const bgColor = styles.backgroundColor || (isDark ? '#111110' : '#f4f3f1');
	const fgColor = styles.color || (isDark ? '#e8e6e2' : '#171614');
	const dotColor =
		styles.caretColor || (isDark ? 'rgba(193, 190, 184, 0.2)' : 'rgba(69, 67, 63, 0.24)');
	const selectionStroke = styles.accentColor || (isDark ? '#6dcce0' : '#0b6884');
	const selectionFill = styles.textDecorationColor || 'rgba(109, 204, 224, 0.12)';
	const captureRadiusPx = parseFloat(styles.getPropertyValue('--radius-lg')) || 12;
	const captureRadiusWorld = captureRadiusPx / camera.zoom;
	const inkOverride = isDark ? fgColor : undefined;

	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.fillStyle = bgColor;
	ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

	applyCameraTransform(ctx, camera, dpr);
	drawDotGrid(ctx, camera, viewportWidth, viewportHeight, dotColor);

	const imageBorderColor = isDark ? 'rgba(232, 230, 226, 0.16)' : 'rgba(23, 22, 20, 0.14)';
	for (const img of images) {
		const { rect } = img;
		if (rect.width <= 0 || rect.height <= 0) continue;
		const isSelected = selectedImageSet.has(img.id);
		const isHovered = img.id === hoveredImageId && !isSelected;
		const r = Math.min(captureRadiusWorld, rect.width / 2, rect.height / 2);

		ctx.save();
		ctx.beginPath();
		ctx.roundRect(rect.x, rect.y, rect.width, rect.height, r);
		ctx.clip();
		ctx.drawImage(img.canvas, rect.x, rect.y, rect.width, rect.height);
		ctx.restore();

		ctx.save();
		ctx.strokeStyle = isSelected || isHovered ? selectionStroke : imageBorderColor;
		ctx.lineWidth = (isSelected ? 2.4 : isHovered ? 2 : 1) / camera.zoom;
		ctx.beginPath();
		ctx.roundRect(rect.x, rect.y, rect.width, rect.height, r);
		ctx.stroke();
		ctx.restore();
	}

	for (const stroke of strokes) {
		drawStroke(ctx, stroke, inkOverride);
	}
	if (activeStroke) {
		drawStroke(ctx, activeStroke, inkOverride);
	}

	let needsAnotherFrame = false;
	const now = performance.now();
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
				delete shrinkAnims[group.id];
				drawRect = group.rect;
			} else {
				needsAnotherFrame = true;
			}
		}

		if (drawRect.width > 0 && drawRect.height > 0) {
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
			ctx.save();
			ctx.strokeStyle = selectionStroke;
			ctx.lineWidth = (isSelected ? 2.4 : isHovered ? 2 : group.open ? 1.8 : 1.35) / camera.zoom;
			ctx.setLineDash(isSelected || isHovered ? [] : [6 / camera.zoom, 4 / camera.zoom]);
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
