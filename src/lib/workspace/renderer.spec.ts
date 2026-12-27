import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DotGridRenderer } from './renderer-dot-grid.ts';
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
let dotGrid: DotGridRenderer;

beforeEach(() => {
	testCanvas = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
	renderer = new WorkspaceRenderer();
	dotGrid = new DotGridRenderer();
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
	const createdCanvases: MockOffscreenCanvas[] = [];
	const backdropContexts: ReturnType<typeof makeMockCtx>[] = [];
	class MockOffscreenCanvas {
		width: number;
		height: number;
		ctx: ReturnType<typeof makeMockCtx>;
		constructor(w: number, h: number) {
			this.width = w;
			this.height = h;
			this.ctx = makeMockCtx();
			createdCanvases.push(this);
			backdropContexts.push(this.ctx);
		}
		getContext() {
			return this.ctx;
		}
	}
	vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
	return Object.assign(backdropContexts, { createdCanvases });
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
	dotGrid.dispose();
	vi.unstubAllGlobals();
});

describe('DotGridRenderer', () => {
	it('returns early when zoom is below the 10px scaled spacing threshold', () => {
		const ctx = makeMockCtx();
		dotGrid.draw(
			ctx as unknown as CanvasRenderingContext2D,
			{ x: 0, y: 0, zoom: 0.35 },
			1920,
			1080,
			'#ccc',
			1
		);

		expect(ctx.beginPath).not.toHaveBeenCalled();
		expect(ctx.fill).not.toHaveBeenCalled();
		expect(ctx.fillRect).not.toHaveBeenCalled();
	});

	it('uses a cached CanvasPattern tile and single fillRect call when supported, invalidating on color or zoom change', () => {
		const createdTiles: unknown[] = [];
		class MockOffscreenCanvas {
			width: number;
			height: number;
			constructor(w: number, h: number) {
				this.width = w;
				this.height = h;
				createdTiles.push(this);
			}
			getContext() {
				return {
					clearRect: vi.fn(),
					beginPath: vi.fn(),
					arc: vi.fn(),
					fill: vi.fn(),
					fillStyle: ''
				};
			}
		}

		class MockDOMMatrix {
			translate() {
				return this;
			}
			scale() {
				return this;
			}
		}

		vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
		vi.stubGlobal('DOMMatrix', MockDOMMatrix);

		const setTransform = vi.fn();
		const createPattern = vi.fn(() => ({ setTransform }));
		const ctx = makeMockCtx();
		ctx.createPattern = createPattern;

		// Zoom 1.0 on 1920x1080: 1 fillRect, 0 per-dot fills
		dotGrid.draw(
			ctx as unknown as CanvasRenderingContext2D,
			{ x: 0, y: 0, zoom: 1 },
			1920,
			1080,
			'rgba(0,0,0,0.2)',
			1
		);
		expect(ctx.fillRect).toHaveBeenCalledTimes(1);
		expect(ctx.fill).not.toHaveBeenCalled();
		expect(createPattern).toHaveBeenCalledTimes(1);

		// Repeated frame with same zoom and color reuses cached pattern
		dotGrid.draw(
			ctx as unknown as CanvasRenderingContext2D,
			{ x: 100, y: 50, zoom: 1 },
			1920,
			1080,
			'rgba(0,0,0,0.2)',
			1
		);
		expect(ctx.fillRect).toHaveBeenCalledTimes(2);
		expect(createPattern).toHaveBeenCalledTimes(1);

		// Color change invalidates tile & pattern
		dotGrid.draw(
			ctx as unknown as CanvasRenderingContext2D,
			{ x: 100, y: 50, zoom: 1 },
			1920,
			1080,
			'rgba(255,255,255,0.2)',
			1
		);
		expect(createPattern).toHaveBeenCalledTimes(2);

		// Zoom 0.36 invalidates tile & pattern and still issues only 1 fillRect
		ctx.fillRect.mockClear();
		dotGrid.draw(
			ctx as unknown as CanvasRenderingContext2D,
			{ x: 0, y: 0, zoom: 0.36 },
			1920,
			1080,
			'rgba(255,255,255,0.2)',
			1
		);
		expect(createPattern).toHaveBeenCalledTimes(3);
		expect(ctx.fillRect).toHaveBeenCalledTimes(1);
	});

	it('falls back to a single batched path fill when pattern APIs are unavailable', () => {
		const ctx = makeMockCtx();
		dotGrid.draw(
			ctx as unknown as CanvasRenderingContext2D,
			{ x: 0, y: 0, zoom: 1 },
			1920,
			1080,
			'#ccc',
			1
		);

		expect(ctx.beginPath).toHaveBeenCalledTimes(1);
		expect(ctx.fill).toHaveBeenCalledTimes(1);
		expect(ctx.arc).toHaveBeenCalled();
	});
});

describe('renderWorkspaceCanvas', () => {
	it('culls off-screen strokes and images while drawing intersecting, edge-touching, and active strokes', () => {
		stubCanvasTheme();

		const ctx = makeMockCtx();

		const visibleStroke = makeStroke('s-vis', 100, 100);
		const edgeStroke = makeStroke('s-edge', 804, 100); // bounds.x = 800, touches right viewport edge
		const offscreenStroke = makeStroke('s-off', 2000, 2000);
		const activeOffscreen = makeStroke('s-active', 3000, 3000);

		const visibleImage = createTestImage('img-vis', 50, 50, { width: 100, height: 80 });
		const offscreenImage = createTestImage('img-off', 1500, 1500, { width: 100, height: 80 });

		renderScene(ctx, {
			strokes: [visibleStroke, edgeStroke, offscreenStroke],
			activeStroke: activeOffscreen,
			images: [visibleImage, offscreenImage]
		});

		// Only 1 image drawn (visibleImage); offscreenImage skipped
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		expect(ctx.drawImage).toHaveBeenCalledWith(visibleImage.canvas, 50, 50, 100, 80);

		// 2-point strokes call ctx.stroke() once each; visibleStroke + edgeStroke + activeOffscreen = 3
		// Plus 1 ctx.stroke() for the visible image border = 4 total
		expect(ctx.stroke).toHaveBeenCalledTimes(4);
	});

	it('caches getComputedStyle tokens per canvas and re-reads only when resolvedTheme toggles', () => {
		const getComputedStyleMock = stubCanvasTheme();
		const ctx = makeMockCtx();

		renderScene(ctx, { resolvedTheme: 'light' });
		renderScene(ctx, { resolvedTheme: 'light' });
		renderScene(ctx, { resolvedTheme: 'light' });
		expect(getComputedStyleMock).toHaveBeenCalledTimes(1);

		renderScene(ctx, { resolvedTheme: 'dark' });
		renderScene(ctx, { resolvedTheme: 'dark' });
		expect(getComputedStyleMock).toHaveBeenCalledTimes(2);
	});

	it('culls offscreen captures so 99 offscreen captures match the 1-visible baseline', () => {
		stubCanvasTheme();

		const visibleCapture = makeCapture('cap-vis', 100, 100, 120, 60);

		const baselineCtx = makeMockCtx();
		renderScene(baselineCtx, { captureGroups: [visibleCapture] });

		const offscreenCaptures: CaptureGroup[] = [];
		for (let i = 0; i < 99; i++) {
			const col = i % 10;
			const row = Math.floor(i / 10);
			offscreenCaptures.push(makeCapture(`cap-off-${i}`, 2000 + col * 220, 2000 + row * 140));
		}

		const culledCtx = makeMockCtx();
		renderScene(culledCtx, {
			captureGroups: [visibleCapture, ...offscreenCaptures]
		});

		expect(culledCtx.save.mock.calls.length).toBe(baselineCtx.save.mock.calls.length);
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

		const needsMore = renderScene(ctx, {
			captureGroups: [offscreenCapture],
			shrinkAnims: activeAnims,
			now
		});
		expect(needsMore).toBe(true);
		expect(activeAnims['cap-anim']).toBeDefined();
		expect(ctx.roundRect).not.toHaveBeenCalled();

		// Expired animation returns false and leaves caller shrinkAnims untouched
		activeAnims['cap-anim'] = {
			from: { x: 2980, y: 2980, width: 160, height: 100 },
			to: { x: 3000, y: 3000, width: 120, height: 60 },
			start: now - 500,
			duration: 200
		};
		const needsMoreAfter = renderScene(ctx, {
			captureGroups: [offscreenCapture],
			shrinkAnims: activeAnims,
			now
		});
		expect(needsMoreAfter).toBe(false);
		expect(activeAnims['cap-anim']).toBeDefined();
	});

	it('applies transient ctx.translate for dragged strokes and culls with shifted viewport bounds', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();

		// Stroke starts offscreen at x=-150, dragged +250 into the viewport
		const draggedIn = makeStroke('s-drag-in', -150, 100);
		// Stroke starts visible at x=100, dragged +1000 out of the viewport
		const draggedOut = makeStroke('s-drag-out', 100, 100);
		const stationary = makeStroke('s-still', 200, 200);

		renderScene(ctx, {
			strokes: [draggedIn, stationary],
			draggedStrokeOffset: {
				strokeIds: new Set(['s-drag-in']),
				dx: 250,
				dy: 30
			}
		});

		expect(ctx.translate).toHaveBeenCalledTimes(1);
		expect(ctx.translate).toHaveBeenCalledWith(250, 30);
		// Both draggedIn (shifted into viewport) and stationary drawn
		expect(ctx.stroke).toHaveBeenCalledTimes(2);
		// Original stroke coordinates remain untouched
		expect(draggedIn.points[0].x).toBe(-150);

		ctx.translate.mockClear();
		ctx.stroke.mockClear();
		renderScene(ctx, {
			strokes: [draggedOut],
			draggedStrokeOffset: {
				strokeIds: new Set(['s-drag-out']),
				dx: 1000,
				dy: 0
			}
		});

		// draggedOut is shifted out of the viewport and culled
		expect(ctx.translate).not.toHaveBeenCalled();
		expect(ctx.stroke).not.toHaveBeenCalled();
	});

	it('caches the static backdrop onto an OffscreenCanvas during active drawing and invalidates on state changes', () => {
		stubCanvasTheme();
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const active = makeStroke('s-active', 200, 200);
		const sharedEmptySet = new Set<string>();

		const baseParams: FlatRenderOverrides = {
			strokes: committed,
			activeStroke: active,
			selectedImageSet: sharedEmptySet,
			selectedCaptureSet: sharedEmptySet
		};

		// Frame 1: builds backdrop once, blits to main ctx, draws activeStroke on main ctx
		renderScene(ctx, baseParams);
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2); // 2 committed strokes
		expect(ctx.drawImage).toHaveBeenCalledTimes(1); // blitted backdrop
		expect(ctx.stroke).toHaveBeenCalledTimes(1); // activeStroke (2 points)

		// Frame 2: appending points to activeStroke reuses cached backdrop without redrawing committed strokes
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		active.points.push({ x: 240, y: 220, pressure: 0.5 });
		renderScene(ctx, baseParams);
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);

		// Frame 3: camera change invalidates and redraws backdrop
		renderScene(ctx, { ...baseParams, camera: { x: 25, y: 0, zoom: 1 } });
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 4: theme change invalidates and redraws backdrop
		backdropCtx.stroke.mockClear();
		renderScene(ctx, { ...baseParams, camera: { x: 25, y: 0, zoom: 1 }, resolvedTheme: 'dark' });
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 5: dpr change invalidates and redraws backdrop
		backdropCtx.stroke.mockClear();
		renderScene(ctx, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 },
			resolvedTheme: 'dark',
			dpr: 2
		});
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 6: hoveredImageId change keeps cached backdrop valid and draws highlight in overlay
		const images = [createTestImage('img-1', 10, 10, { width: 60, height: 40 })];
		renderScene(ctx, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 },
			resolvedTheme: 'dark',
			dpr: 2,
			images,
			hoveredImageId: null
		});
		backdropCtx.fillRect.mockClear();
		ctx.stroke.mockClear();
		renderScene(ctx, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 },
			resolvedTheme: 'dark',
			dpr: 2,
			images,
			hoveredImageId: 'img-1'
		});
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(ctx.stroke).toHaveBeenCalledTimes(1);
	});

	it('reuses OffscreenCanvas across pen lift, stamps only the appended stroke, and invalidates on in-place replacement or erase', () => {
		stubCanvasTheme();
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const nextStroke = makeStroke('s3', 200, 200);

		// Frame 1: active drawing builds the offscreen backdrop once
		renderScene(ctx, { strokes: committed, activeStroke: nextStroke });
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 2: pen lift commits nextStroke and clears activeStroke -> reuses buffer and stamps only s3
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.stroke.mockClear();
		committed.push(nextStroke);
		renderScene(ctx, { strokes: committed, activeStroke: null });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).not.toHaveBeenCalled(); // no full clear/rebuild
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(1); // only s3 stamped
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		expect(ctx.stroke).not.toHaveBeenCalled();

		// Frame 3: in-place stroke replacement (without baseSceneVersion) invalidates and rebuilds into reused buffer
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		committed[0] = makeStroke('s1', 65, 65);
		renderScene(ctx, { strokes: committed, activeStroke: null });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(3);

		// Frame 4: erasing a stroke invalidates and rebuilds into the same buffer
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		committed.splice(1, 1);
		renderScene(ctx, { strokes: committed, activeStroke: null });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 5: baseSceneVersion increment forces rebuild even when strokes reference/length are unchanged
		renderScene(ctx, { strokes: committed, activeStroke: null, baseSceneVersion: 1 });
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		committed[0] = makeStroke('s1', 80, 80);
		renderScene(ctx, { strokes: committed, activeStroke: null, baseSceneVersion: 2 });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);
	});

	it('blits cached backdrop without redrawing committed strokes during selectionRect frames', () => {
		stubCanvasTheme();
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const c1 = makeCapture('c1', 40, 40, 100, 60);

		renderScene(ctx, { strokes: committed, captureGroups: [c1] });
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		backdropCtx.stroke.mockClear();
		backdropCtx.fillRect.mockClear();
		ctx.drawImage.mockClear();
		ctx.roundRect.mockClear();
		for (let i = 1; i <= 5; i++) {
			renderScene(ctx, {
				strokes: committed,
				captureGroups: [c1],
				selectionRect: { x: 20, y: 20, width: 40 * i, height: 30 * i }
			});
		}
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(5);
		expect(ctx.roundRect).toHaveBeenCalled();
	});

	it('caches static backdrop across stroke, image, and combined drags, hover/selection toggles, and drag end', () => {
		stubCanvasTheme();
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const strokes = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const images = [
			createTestImage('img-0', 40, 40, { width: 100, height: 80 }),
			createTestImage('img-1', 190, 40, { width: 100, height: 80 })
		];

		// Initial idle frame builds backdrop once with both strokes and both images
		renderScene(ctx, { strokes, images, baseSceneVersion: 0 });
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(2);

		// Hover/selection toggles keep cached backdrop valid
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		renderScene(ctx, { strokes, images, hoveredImageId: 'img-0', baseSceneVersion: 0 });
		renderScene(ctx, {
			strokes,
			images,
			selectedImageSet: new Set(['img-0']),
			hoveredImageId: 'img-1',
			baseSceneVersion: 0
		});
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.drawImage).not.toHaveBeenCalled();

		// Stroke drag: rebuilds backdrop once excluding s1, then hits cache (including new Set with identical ids)
		const draggedStrokeIds = new Set(['s1']);
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		renderScene(ctx, {
			strokes,
			images,
			baseSceneVersion: 0,
			draggedStrokeOffset: { strokeIds: draggedStrokeIds, dx: 40, dy: 20 }
		});
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(3); // s2 + 2 static image borders

		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		for (let i = 1; i <= 3; i++) {
			renderScene(ctx, {
				strokes,
				images,
				baseSceneVersion: 0,
				draggedStrokeOffset: {
					strokeIds: i === 3 ? new Set(['s1']) : draggedStrokeIds,
					dx: 40 + i * 10,
					dy: 20 + i * 5
				}
			});
		}
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.stroke).not.toHaveBeenCalled();

		// Image drag: rebuilds backdrop once excluding img-0, then hits cache
		const draggedImageIds = new Set(['img-0']);
		const selectedImageSet = new Set(['img-0']);
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		renderScene(ctx, {
			strokes,
			images,
			selectedImageSet,
			draggedImageOffset: { imageIds: draggedImageIds, dx: 25, dy: 15 },
			baseSceneVersion: 0
		});
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(1);

		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		renderScene(ctx, {
			strokes,
			images,
			selectedImageSet,
			draggedImageOffset: { imageIds: draggedImageIds, dx: 45, dy: 25 },
			baseSceneVersion: 0
		});
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.drawImage).not.toHaveBeenCalled();

		// Combined stroke + image drag: rebuilds once excluding both, then hits cache
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		renderScene(ctx, {
			strokes,
			images,
			selectedImageSet,
			draggedImageOffset: { imageIds: draggedImageIds, dx: 30, dy: 20 },
			draggedStrokeOffset: { strokeIds: draggedStrokeIds, dx: 30, dy: 20 },
			baseSceneVersion: 0
		});
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(1);

		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		renderScene(ctx, {
			strokes,
			images,
			selectedImageSet,
			draggedImageOffset: { imageIds: draggedImageIds, dx: 35, dy: 25 },
			draggedStrokeOffset: { strokeIds: draggedStrokeIds, dx: 35, dy: 25 },
			baseSceneVersion: 0
		});
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.drawImage).not.toHaveBeenCalled();

		// Drag end rebuilds full scene once into the same buffer
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		renderScene(ctx, { strokes, images, baseSceneVersion: 1 });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(2);
	});

	it('keeps activeStroke below capture borders and advances shrinkAnims while blitting cached backdrop', () => {
		stubCanvasTheme();
		installMockOffscreenCanvas();

		const callOrder: string[] = [];
		const ctx = makeMockCtx();
		ctx.lineTo.mockImplementation(() => {
			callOrder.push('activeStroke');
		});
		ctx.roundRect.mockImplementation(() => {
			callOrder.push('captureBorder');
		});

		const c1 = makeCapture('c1', 40, 40, 120, 60);
		const now = performance.now();
		const shrinkAnims: Record<string, ShrinkAnim | undefined> = {
			c1: {
				from: { x: 20, y: 20, width: 160, height: 100 },
				to: { x: 40, y: 40, width: 120, height: 60 },
				start: now - 40,
				duration: 200
			}
		};

		const needsMore = renderScene(ctx, {
			strokes: [makeStroke('s1', 50, 50)],
			activeStroke: makeStroke('s-active', 70, 70),
			captureGroups: [c1],
			shrinkAnims
		});

		expect(needsMore).toBe(true);
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		const strokeIdx = callOrder.indexOf('activeStroke');
		const borderIdx = callOrder.indexOf('captureBorder');
		expect(strokeIdx).toBeGreaterThanOrEqual(0);
		expect(borderIdx).toBeGreaterThan(strokeIdx);
	});

	it('renders rounded border frame for undecoded visible images and invalidates backdropCache mid-stroke once decoded', () => {
		stubCanvasTheme();
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const pendingImage: CanvasImage = {
			id: 'img-pending',
			rect: { x: 60, y: 60, width: 140, height: 90 }
		};
		const activeStroke = makeStroke('s-active', 100, 100);

		// Frame 1: undecoded visible image draws border frame without calling drawImage on backdrop
		renderScene(ctx, { images: [pendingImage], activeStroke, baseSceneVersion: 0 });
		expect(backdropContexts).toHaveLength(1);
		expect(backdropContexts[0].drawImage).not.toHaveBeenCalled();
		expect(backdropContexts[0].roundRect).toHaveBeenCalledTimes(1);
		expect(backdropContexts[0].stroke).toHaveBeenCalledTimes(1);

		// Frame 2: image decode finishes during active stroke -> new images array & bumped baseSceneVersion invalidates backdropCache
		const decodedSurface = { width: 280, height: 180 } as unknown as ImageBitmap;
		const hydratedImage: CanvasImage = { ...pendingImage, canvas: decodedSurface };
		renderScene(ctx, { images: [hydratedImage], activeStroke, baseSceneVersion: 1 });
		expect(backdropContexts[0].drawImage).toHaveBeenCalledTimes(1);
		expect(backdropContexts[0].drawImage).toHaveBeenCalledWith(decodedSurface, 60, 60, 140, 90);
	});

	it('resolves --canvas-image-border through theme cache and releases offscreen canvases on reset/dispose', () => {
		const getComputedStyleMock = stubCanvasTheme({
			'--canvas-image-border': 'rgba(12, 34, 56, 0.7)'
		});
		const backdropContexts = installMockOffscreenCanvas();

		const ctx = makeMockCtx();
		const img = createTestImage('img-border', 20, 20, { width: 100, height: 80 });
		const strokeStyles: string[] = [];
		const r = new WorkspaceRenderer();

		renderScene(ctx, { images: [img], baseSceneVersion: 0 }, testCanvas, r);
		const backdropCanvas = backdropContexts.createdCanvases[0];
		expect(backdropCanvas.width).toBe(800);
		expect(backdropCanvas.height).toBe(600);
		backdropContexts[0].stroke.mockImplementation(() => {
			strokeStyles.push(backdropContexts[0].strokeStyle);
		});
		renderScene(ctx, { images: [img], baseSceneVersion: 1 }, testCanvas, r);
		expect(strokeStyles).toContain('rgba(12, 34, 56, 0.7)');

		// reset() clears theme cache and zeroes offscreen backdrop dimensions
		r.reset();
		expect(backdropCanvas.width).toBe(0);
		expect(backdropCanvas.height).toBe(0);
		expect(getComputedStyleMock).toHaveBeenCalledTimes(1);

		renderScene(ctx, { images: [img], baseSceneVersion: 2 }, testCanvas, r);
		expect(getComputedStyleMock).toHaveBeenCalledTimes(2);
		const nextBackdrop = backdropContexts.createdCanvases[1];
		expect(nextBackdrop.width).toBe(800);

		// dispose() zeroes the newly created offscreen canvas too
		r.dispose();
		expect(nextBackdrop.width).toBe(0);
		expect(nextBackdrop.height).toBe(0);
	});
});
