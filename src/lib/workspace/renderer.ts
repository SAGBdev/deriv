import { applyCameraTransform, drawStroke, screenToWorld } from '#lib/canvas/camera.ts';
import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import {
	clipRayToRectEdge,
	computeLinkCurve,
	type CaptureChain,
	type LinkCurveGeometry
} from './graph.ts';
import type { CanvasImage, CaptureGroup, CaptureLink, LinkDragState, ShrinkAnim } from './types.ts';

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
	links: readonly CaptureLink[];
	chains: readonly CaptureChain[];
	selectedLinkId: string | null;
	hoveredLinkId: string | null;
	linkDrag: LinkDragState | null;
	shrinkAnims: Record<string, ShrinkAnim | undefined>;
	selectionRect: Rect | null;
}

function drawArrowCurve(
	ctx: CanvasRenderingContext2D,
	curve: LinkCurveGeometry,
	zoom: number,
	color: string,
	options: { selected?: boolean; hovered?: boolean; dashed?: boolean } = {}
): void {
	const { selected = false, hovered = false, dashed = false } = options;
	const lineWidth = (selected ? 3 : hovered ? 2.6 : 2) / zoom;

	if (selected || hovered) {
		ctx.save();
		ctx.strokeStyle = color;
		ctx.globalAlpha = selected ? 0.24 : 0.14;
		ctx.lineWidth = (selected ? 9 : 7) / zoom;
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.moveTo(curve.start.x, curve.start.y);
		ctx.quadraticCurveTo(curve.control.x, curve.control.y, curve.end.x, curve.end.y);
		ctx.stroke();
		ctx.restore();
	}

	ctx.save();
	ctx.strokeStyle = color;
	ctx.lineWidth = lineWidth;
	ctx.lineCap = 'round';
	if (dashed) {
		ctx.setLineDash([6 / zoom, 5 / zoom]);
	}
	ctx.beginPath();
	ctx.moveTo(curve.start.x, curve.start.y);
	ctx.quadraticCurveTo(curve.control.x, curve.control.y, curve.end.x, curve.end.y);
	ctx.stroke();
	ctx.restore();

	// Arrowhead aligned with tangent at t = 1 (end - control)
	const tx = curve.end.x - curve.control.x;
	const ty = curve.end.y - curve.control.y;
	const angle = Math.atan2(ty, tx);
	const headLen = (selected ? 11 : 9.5) / zoom;
	const spread = Math.PI / 6;

	ctx.save();
	ctx.fillStyle = color;
	ctx.beginPath();
	ctx.moveTo(curve.end.x, curve.end.y);
	ctx.lineTo(
		curve.end.x - headLen * Math.cos(angle - spread),
		curve.end.y - headLen * Math.sin(angle - spread)
	);
	ctx.lineTo(
		curve.end.x - headLen * Math.cos(angle + spread),
		curve.end.y - headLen * Math.sin(angle + spread)
	);
	ctx.closePath();
	ctx.fill();
	ctx.restore();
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
		links,
		chains,
		selectedLinkId,
		hoveredLinkId,
		linkDrag,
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
	const chainColor =
		styles.outlineColor && styles.outlineColor !== 'rgb(0, 0, 0)'
			? styles.outlineColor
			: isDark
				? '#b594f6'
				: '#5d3fb8';
	const chainBadgeText = isDark ? '#17151f' : '#ffffff';
	const invalidColor = isDark ? '#f28b82' : '#b83227';
	const captureRadiusPx = parseFloat(styles.getPropertyValue('--radius-lg')) || 12;
	const captureRadiusWorld = captureRadiusPx / camera.zoom;
	const inkOverride = isDark ? fgColor : undefined;

	const stepNumberByCaptureId = new Map<string, number>();
	for (const chain of chains) {
		for (const [id, index] of chain.nodeIndexById) {
			stepNumberByCaptureId.set(id, index);
		}
	}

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
	const drawnRectById = new Map<string, Rect>();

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

		drawnRectById.set(group.id, drawRect);

		if (drawRect.width > 0 && drawRect.height > 0) {
			const isSelected = selectedCaptureSet.has(group.id);
			const isHovered = group.id === hoveredCaptureId && !isSelected;
			const stepNum = stepNumberByCaptureId.get(group.id);
			const isLinked = stepNum !== undefined;
			const isLinkSource = linkDrag?.fromId === group.id;
			const isLinkTarget = linkDrag?.targetId === group.id;
			const isInvalidTarget = linkDrag?.invalidTargetId === group.id;
			const r = Math.min(captureRadiusWorld, drawRect.width / 2, drawRect.height / 2);

			if (isSelected || isHovered || isLinkSource || isLinkTarget) {
				ctx.save();
				ctx.fillStyle = isLinkSource || isLinkTarget ? chainColor : selectionFill;
				if (isLinkSource || isLinkTarget) {
					ctx.globalAlpha = isLinkTarget ? 0.16 : 0.1;
				}
				ctx.beginPath();
				ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
				ctx.fill();
				ctx.restore();
			}

			const borderColor = isInvalidTarget
				? invalidColor
				: isLinkSource || isLinkTarget || (isLinked && !isSelected)
					? chainColor
					: selectionStroke;
			const solidBorder =
				isSelected || isHovered || isLinkSource || isLinkTarget || isInvalidTarget;

			ctx.save();
			ctx.strokeStyle = borderColor;
			ctx.lineWidth =
				(isSelected || isLinkTarget
					? 2.4
					: isHovered || isLinkSource
						? 2
						: group.open || isLinked
							? 1.8
							: 1.35) / camera.zoom;
			ctx.setLineDash(solidBorder ? [] : [6 / camera.zoom, 4 / camera.zoom]);
			ctx.beginPath();
			ctx.roundRect(drawRect.x, drawRect.y, drawRect.width, drawRect.height, r);
			ctx.stroke();
			ctx.restore();

			// Step order badge for linked captures
			if (stepNum !== undefined) {
				const badgeSize = 20 / camera.zoom;
				const badgeOffset = 6 / camera.zoom;
				const bx = drawRect.x + badgeOffset;
				const by = drawRect.y + badgeOffset;
				ctx.save();
				ctx.fillStyle = chainColor;
				ctx.beginPath();
				ctx.roundRect(bx, by, badgeSize, badgeSize, 6 / camera.zoom);
				ctx.fill();
				ctx.fillStyle = chainBadgeText;
				ctx.font = `600 ${11 / camera.zoom}px Inter, system-ui, sans-serif`;
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText(String(stepNum), bx + badgeSize / 2, by + badgeSize / 2 + 0.5 / camera.zoom);
				ctx.restore();
			}
		}
	}

	// Render directed links between capture groups
	const edgePad = 5 / camera.zoom;
	for (const link of links) {
		const fromRect = drawnRectById.get(link.fromId);
		const toRect = drawnRectById.get(link.toId);
		if (!fromRect || !toRect) continue;
		const curve = computeLinkCurve(fromRect, toRect, edgePad);
		drawArrowCurve(ctx, curve, camera.zoom, chainColor, {
			selected: link.id === selectedLinkId,
			hovered: link.id === hoveredLinkId
		});
	}

	// Render in-progress link arrow drag
	if (linkDrag) {
		const fromRect = drawnRectById.get(linkDrag.fromId);
		if (fromRect) {
			const targetRect = linkDrag.targetId ? drawnRectById.get(linkDrag.targetId) : undefined;
			const curve: LinkCurveGeometry = targetRect
				? computeLinkCurve(fromRect, targetRect, edgePad)
				: (() => {
						const start = clipRayToRectEdge(fromRect, linkDrag.currentWorld, edgePad);
						const end = linkDrag.currentWorld;
						const midX = (start.x + end.x) / 2;
						const midY = (start.y + end.y) / 2;
						return { start, control: { x: midX, y: midY }, end };
					})();
			drawArrowCurve(
				ctx,
				curve,
				camera.zoom,
				linkDrag.invalidTargetId ? invalidColor : chainColor,
				{
					dashed: !targetRect,
					hovered: Boolean(targetRect)
				}
			);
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
