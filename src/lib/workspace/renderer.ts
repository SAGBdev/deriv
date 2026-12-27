import { screenToWorld } from '#lib/canvas/camera.ts';
import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import { BackdropCache } from './renderer-backdrop.ts';
import { DotGridRenderer } from './renderer-dot-grid.ts';
import { renderForegroundOverlays } from './renderer-overlays.ts';
import { CanvasThemeCache } from './renderer-theme.ts';
import type { CanvasImage, CaptureGroup, ShrinkAnim } from './types.ts';

export interface WorkspaceViewportFrame {
	camera: Camera;
	dpr: number;
	viewportWidth: number;
	viewportHeight: number;
	resolvedTheme: 'light' | 'dark';
}

export interface WorkspaceSceneFrame {
	strokes: readonly Stroke[];
	images: readonly CanvasImage[];
	captureGroups: readonly CaptureGroup[];
	baseSceneVersion?: number;
}

export interface WorkspaceSelectionFrame {
	selectedImageSet: ReadonlySet<string>;
	hoveredImageId: string | null;
	selectedCaptureSet: ReadonlySet<string>;
	openCaptureSet?: ReadonlySet<string>;
	hoveredCaptureId: string | null;
}

export interface WorkspaceOverlayFrame {
	activeStroke: Stroke | null;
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
	now?: number;
}

export interface RenderWorkspaceFrame {
	viewport: WorkspaceViewportFrame;
	scene: WorkspaceSceneFrame;
	selection: WorkspaceSelectionFrame;
	overlays: WorkspaceOverlayFrame;
}

/**
 * Instantiable workspace canvas renderer owning theme, dot-grid, and backdrop caches.
 * Call reset() on canvas detach and dispose() on controller teardown to release offscreen buffers.
 */
export class WorkspaceRenderer {
	private readonly themeCache = new CanvasThemeCache();
	private readonly dotGrid = new DotGridRenderer();
	private readonly backdropCache = new BackdropCache(this.dotGrid);

	/**
	 * Renders the workspace canvas (background, dot grid, strokes, capture boxes, and selection rect).
	 * Returns true if any shrink animation is still in progress and needs another frame.
	 */
	render(
		ctx: CanvasRenderingContext2D,
		canvasEl: HTMLCanvasElement,
		frame: RenderWorkspaceFrame
	): boolean {
		const { viewport, scene, selection, overlays } = frame;
		const { camera, dpr, viewportWidth, viewportHeight, resolvedTheme } = viewport;
		const { strokes, images, captureGroups, baseSceneVersion } = scene;
		const {
			activeStroke,
			shrinkAnims,
			selectionRect,
			draggedStrokeOffset = null,
			draggedImageOffset = null
		} = overlays;

		const theme = this.themeCache.resolve(canvasEl, resolvedTheme);
		let viewportWorldRect: Rect | null = null;
		if (viewportWidth > 0 && viewportHeight > 0) {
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

		this.backdropCache.drawBase(ctx, {
			canvasEl,
			camera,
			dpr,
			viewportWidth,
			viewportHeight,
			resolvedTheme,
			theme,
			strokes,
			images,
			baseSceneVersion,
			viewportWorldRect,
			excludedStrokeIds: hasActiveStrokeDrag ? draggedStrokeOffset.strokeIds : null,
			excludedImageIds: hasActiveImageDrag ? draggedImageOffset.imageIds : null
		});

		return renderForegroundOverlays(ctx, {
			camera,
			theme,
			viewportWorldRect,
			strokes,
			images,
			captureGroups,
			selectedImageSet: selection.selectedImageSet,
			hoveredImageId: selection.hoveredImageId,
			selectedCaptureSet: selection.selectedCaptureSet,
			openCaptureSet: selection.openCaptureSet,
			hoveredCaptureId: selection.hoveredCaptureId,
			activeStroke,
			shrinkAnims,
			selectionRect,
			draggedStrokeOffset,
			draggedImageOffset,
			hasActiveStrokeDrag,
			hasActiveImageDrag,
			now: overlays.now ?? performance.now()
		});
	}

	reset(): void {
		this.backdropCache.reset();
		this.dotGrid.reset();
		this.themeCache.reset();
	}

	dispose(): void {
		this.backdropCache.dispose();
		this.dotGrid.dispose();
		this.themeCache.dispose();
	}
}
