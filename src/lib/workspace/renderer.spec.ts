import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	WorkspaceRenderer,
	type WorkspaceOverlayFrame,
	type WorkspaceSceneFrame,
	type WorkspaceSelectionFrame,
	type WorkspaceViewportFrame
} from './renderer.ts';
import { createTestCaptureGroup, createTestImage, createTestStroke } from './test-helpers.ts';
import type { CanvasImage, CaptureGroup, ShrinkAnim } from './types.ts';

let testCanvas: HTMLCanvasElement;
let renderer: WorkspaceRenderer;

beforeEach(() => {
	testCanvas = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
	renderer = new WorkspaceRenderer();
});

type FlatRenderOverrides = Partial<
	WorkspaceViewportFrame & WorkspaceSceneFrame & WorkspaceSelectionFrame & WorkspaceOverlayFrame
>;

function makeCapture(id: string, x: number, y: number, width = 120, height = 60): CaptureGroup {
	return createTestCaptureGroup(id, x, y, { width, height });
}

function makeStroke(id: string, x: number, y: number) {
	return createTestStroke(id, x, y, [
		{ x, y, pressure: 0.5 },
		{ x: x + 20, y: y + 10, pressure: 0.5 }
	]);
}

function installMockOffscreenCanvas() {
	const backdropContexts: ReturnType<typeof makeMockCtx>[] = [];
	class MockOffscreenCanvas {
		width: number;
		height: number;
		ctx: ReturnType<typeof makeMockCtx>;
		constructor(w: number, h: number) {
			this.width = w;
			this.height = h;
			this.ctx = makeMockCtx();
			backdropContexts.push(this.ctx);
		}
		getContext() {
			return this.ctx;
		}
	}
	vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
	return backdropContexts;
}

function renderScene(
	ctx: ReturnType<typeof makeMockCtx>,
	overrides: FlatRenderOverrides = {},
	canvasEl: HTMLCanvasElement = testCanvas,
	targetRenderer: WorkspaceRenderer = renderer
): boolean {
	return targetRenderer.render(
		ctx as unknown as CanvasRenderingContext2D,
		canvasEl,
		makeFrame(overrides)
	);
}

function stubCanvasTheme(overrides: Record<string, string> = {}) {
	const values: Record<string, string> = {
		'--canvas-dot-color': 'rgba(0,0,0,0.2)',
		'--canvas-selection-stroke': '#0b6884',
		'--canvas-selection-fill': 'rgba(11,104,132,0.12)',
		'--canvas-image-border': 'rgba(23, 22, 20, 0.14)',
		'--md-sys-shape-corner-medium': '12px',
		...overrides
	};
	const getComputedStyleMock = vi.fn(() => ({
		backgroundColor: '#f4f3f1',
		color: '#171614',
		getPropertyValue: (name: string) => values[name] ?? ''
	}));
	vi.stubGlobal('getComputedStyle', getComputedStyleMock);
	return getComputedStyleMock;
}

function makeMockCtx() {
	return {
		save: vi.fn(),
		restore: vi.fn(),
		translate: vi.fn(),
		setTransform: vi.fn(),
		getTransform: vi.fn(() => ({ a: 1 })),
		beginPath: vi.fn(),
		moveTo: vi.fn(),
		lineTo: vi.fn(),
		closePath: vi.fn(),
		quadraticCurveTo: vi.fn(),
		arc: vi.fn(),
		roundRect: vi.fn(),
		clip: vi.fn(),
		fill: vi.fn(),
		stroke: vi.fn(),
		fillRect: vi.fn(),
		drawImage: vi.fn(),
		setLineDash: vi.fn(),
		fillText: vi.fn(),
		clearRect: vi.fn(),
		createPattern: undefined as unknown,
		lineCap: 'butt',
		lineJoin: 'miter',
		lineWidth: 1,
		strokeStyle: '',
		fillStyle: '',
		globalAlpha: 1,
		font: '',
		textAlign: 'start',
		textBaseline: 'alphabetic'
	};
}

function makeFrame(overrides: FlatRenderOverrides = {}) {
	return {
		viewport: {
			camera: overrides.camera ?? { x: 0, y: 0, zoom: 1 },
			dpr: overrides.dpr ?? 1,
			viewportWidth: overrides.viewportWidth ?? 800,
			viewportHeight: overrides.viewportHeight ?? 600,
			resolvedTheme: overrides.resolvedTheme ?? 'light'
		},
		scene: {
			strokes: overrides.strokes ?? [],
			images: overrides.images ?? [],
			captureGroups: overrides.captureGroups ?? [],
			baseSceneVersion: overrides.baseSceneVersion
		},
		selection: {
			selectedImageSet: overrides.selectedImageSet ?? new Set(),
			hoveredImageId: overrides.hoveredImageId ?? null,
			selectedCaptureSet: overrides.selectedCaptureSet ?? new Set(),
			openCaptureSet: overrides.openCaptureSet,
			hoveredCaptureId: overrides.hoveredCaptureId ?? null
		},
		overlays: {
			activeStroke: overrides.activeStroke ?? null,
			shrinkAnims: overrides.shrinkAnims ?? {},
			selectionRect: overrides.selectionRect ?? null,
			draggedStrokeOffset: overrides.draggedStrokeOffset,
			draggedImageOffset: overrides.draggedImageOffset,
			now: overrides.now
		}
	};
}

afterEach(() => {
	renderer.dispose();
	vi.unstubAllGlobals();
});

describe('WorkspaceRenderer', () => {
	it('culls off-screen strokes, images, and captures outside the viewport', () => {
		stubCanvasTheme();

		const visibleStroke = makeStroke('s-vis', 100, 100);
		const offscreenStroke = makeStroke('s-off', 2000, 2000);
		const visibleImage = createTestImage('img-vis', 50, 50, { width: 100, height: 80 });
		const offscreenImage = createTestImage('img-off', 1500, 1500, { width: 100, height: 80 });
		const visibleCapture = makeCapture('cap-vis', 100, 100, 120, 60);
		const offscreenCaptures = Array.from({ length: 50 }, (_, i) =>
			makeCapture(`cap-off-${i}`, 2000 + (i % 10) * 220, 2000 + Math.floor(i / 10) * 140)
		);

		const baselineCtx = makeMockCtx();
		renderScene(baselineCtx, {
			strokes: [visibleStroke],
			images: [visibleImage],
			captureGroups: [visibleCapture]
		});

		const culledCtx = makeMockCtx();
		renderScene(culledCtx, {
			strokes: [visibleStroke, offscreenStroke],
			images: [visibleImage, offscreenImage],
			captureGroups: [visibleCapture, ...offscreenCaptures]
		});

		expect(culledCtx.drawImage).toHaveBeenCalledTimes(1);
		expect(culledCtx.drawImage).toHaveBeenCalledWith(visibleImage.canvas, 50, 50, 100, 80);
		expect(culledCtx.stroke.mock.calls.length).toBe(baselineCtx.stroke.mock.calls.length);
		expect(culledCtx.roundRect.mock.calls.length).toBe(baselineCtx.roundRect.mock.calls.length);
	});

	it('falls back to theme defaults when --canvas-* custom properties are empty or unevaluated', () => {
		stubCanvasTheme({
			'--canvas-dot-color': '',
			'--canvas-selection-stroke': 'var(--md-sys-color-secondary)',
			'--canvas-selection-fill': 'color-mix(in oklab, red 12%, transparent)'
		});
		const ctx = makeMockCtx();
		const c1 = makeCapture('c1', 40, 40, 120, 60);

		const strokeStyles: string[] = [];
		const fillStyles: string[] = [];
		ctx.stroke.mockImplementation(() => {
			strokeStyles.push(ctx.strokeStyle);
		});
		ctx.fill.mockImplementation(() => {
			fillStyles.push(ctx.fillStyle);
		});

		renderScene(ctx, {
			resolvedTheme: 'dark',
			captureGroups: [c1],
			selectedCaptureSet: new Set(['c1'])
		});

		expect(fillStyles).toContain('rgba(193, 190, 184, 0.2)');
		expect(strokeStyles).toContain('#54c9e3');
		expect(fillStyles).toContain('rgba(109, 204, 224, 0.12)');
	});

	it('advances offscreen shrinkAnims while skipping draw calls and without mutating caller state', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();
		const offscreenCapture = makeCapture('cap-anim', 3000, 3000, 120, 60);

		const now = 1000;
		const activeAnims: Record<string, ShrinkAnim | undefined> = {
			'cap-anim': {
				from: { x: 2980, y: 2980, width: 160, height: 100 },
				to: { x: 3000, y: 3000, width: 120, height: 60 },
				start: now - 50,
				duration: 200
			}
		};

		expect(
			renderScene(ctx, {
				captureGroups: [offscreenCapture],
				shrinkAnims: activeAnims,
				now
			})
		).toBe(true);
		expect(activeAnims['cap-anim']).toBeDefined();
		expect(ctx.roundRect).not.toHaveBeenCalled();

		activeAnims['cap-anim'] = {
			from: { x: 2980, y: 2980, width: 160, height: 100 },
			to: { x: 3000, y: 3000, width: 120, height: 60 },
			start: now - 500,
			duration: 200
		};
		expect(
			renderScene(ctx, {
				captureGroups: [offscreenCapture],
				shrinkAnims: activeAnims,
				now
			})
		).toBe(false);
		expect(activeAnims['cap-anim']).toBeDefined();
	});

	it('invalidates cached offscreen backdrop when scene changes or undecoded images finish decoding', () => {
		stubCanvasTheme();
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const pendingImage: CanvasImage = {
			id: 'img-pending',
			rect: { x: 60, y: 60, width: 140, height: 90 }
		};
		const activeStroke = makeStroke('s-active', 100, 100);

		// Frame 1: undecoded visible image renders placeholder without drawImage
		renderScene(ctx, { images: [pendingImage], activeStroke, baseSceneVersion: 0 });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropContexts[0].drawImage).not.toHaveBeenCalled();

		// Frame 2: image decode finishes mid-stroke -> baseSceneVersion bump invalidates backdrop
		const decodedSurface = { width: 280, height: 180 } as unknown as ImageBitmap;
		const hydratedImage: CanvasImage = { ...pendingImage, canvas: decodedSurface };
		renderScene(ctx, { images: [hydratedImage], activeStroke, baseSceneVersion: 1 });
		expect(backdropContexts[0].drawImage).toHaveBeenCalledTimes(1);
		expect(backdropContexts[0].drawImage).toHaveBeenCalledWith(decodedSurface, 60, 60, 140, 90);
	});
});
