import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/geometry.ts';
import type { Stroke } from '#lib/canvas/types.ts';
import { computeCaptureChains } from './graph.ts';
import { drawDotGrid, renderWorkspaceCanvas, type RenderWorkspaceParams } from './renderer.ts';
import type { CanvasImage, CaptureGroup, CaptureLink, ShrinkAnim } from './types.ts';

function makeCapture(id: string, x: number, y: number, width = 120, height = 60): CaptureGroup {
	return {
		id,
		rect: { x, y, width, height },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: 'x',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false
	};
}

function stubCanvasTheme(overrides: Record<string, string> = {}) {
	const values: Record<string, string> = {
		'--canvas-dot-color': 'rgba(0,0,0,0.2)',
		'--canvas-selection-stroke': '#0b6884',
		'--canvas-selection-fill': 'rgba(11,104,132,0.12)',
		'--canvas-chain-color': '#5d3fb8',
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

function makeStroke(id: string, x: number, y: number): Stroke {
	const points = [
		{ x, y, pressure: 0.5 },
		{ x: x + 20, y: y + 10, pressure: 0.5 }
	];
	return {
		id,
		points,
		bounds: computeBounds(points, 4),
		color: '#171614',
		baseWidth: 4
	};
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

function makeParams(overrides: Partial<RenderWorkspaceParams> = {}): RenderWorkspaceParams {
	return {
		camera: { x: 0, y: 0, zoom: 1 },
		dpr: 1,
		viewportWidth: 800,
		viewportHeight: 600,
		resolvedTheme: 'light',
		strokes: [],
		activeStroke: null,
		images: [],
		selectedImageSet: new Set(),
		hoveredImageId: null,
		captureGroups: [],
		selectedCaptureSet: new Set(),
		hoveredCaptureId: null,
		links: [],
		chains: [],
		selectedLinkId: null,
		hoveredLinkId: null,
		linkDrag: null,
		shrinkAnims: {},
		selectionRect: null,
		...overrides
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('drawDotGrid', () => {
	it('returns early when zoom is below the 10px scaled spacing threshold', () => {
		const ctx = makeMockCtx();
		drawDotGrid(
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
		drawDotGrid(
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
		drawDotGrid(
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
		drawDotGrid(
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
		drawDotGrid(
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
		drawDotGrid(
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
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;

		const visibleStroke = makeStroke('s-vis', 100, 100);
		const edgeStroke = makeStroke('s-edge', 804, 100); // bounds.x = 800, touches right viewport edge
		const offscreenStroke = makeStroke('s-off', 2000, 2000);
		const activeOffscreen = makeStroke('s-active', 3000, 3000);

		const visibleImage: CanvasImage = {
			id: 'img-vis',
			rect: { x: 50, y: 50, width: 100, height: 80 },
			canvas: {} as HTMLCanvasElement
		};
		const offscreenImage: CanvasImage = {
			id: 'img-off',
			rect: { x: 1500, y: 1500, width: 100, height: 80 },
			canvas: {} as HTMLCanvasElement
		};

		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes: [visibleStroke, edgeStroke, offscreenStroke],
				activeStroke: activeOffscreen,
				images: [visibleImage, offscreenImage]
			})
		);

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
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;

		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ resolvedTheme: 'light' })
		);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ resolvedTheme: 'light' })
		);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ resolvedTheme: 'light' })
		);
		expect(getComputedStyleMock).toHaveBeenCalledTimes(1);

		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ resolvedTheme: 'dark' })
		);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ resolvedTheme: 'dark' })
		);
		expect(getComputedStyleMock).toHaveBeenCalledTimes(2);
	});

	it('culls offscreen captures and links so 99 offscreen captures and 79 offscreen links match the 1-visible baseline', () => {
		stubCanvasTheme();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;

		const visibleCapture = makeCapture('cap-vis', 100, 100, 120, 60);

		const baselineCtx = makeMockCtx();
		renderWorkspaceCanvas(
			baselineCtx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ captureGroups: [visibleCapture] })
		);

		const offscreenCaptures: CaptureGroup[] = [];
		const offscreenLinks: CaptureLink[] = [];
		for (let i = 0; i < 99; i++) {
			const col = i % 10;
			const row = Math.floor(i / 10);
			offscreenCaptures.push(makeCapture(`cap-off-${i}`, 2000 + col * 220, 2000 + row * 140));
			if (i > 0 && i <= 79) {
				offscreenLinks.push({
					id: `link-off-${i}`,
					fromId: `cap-off-${i - 1}`,
					toId: `cap-off-${i}`,
					label: ''
				});
			}
		}
		const allCaptures = [visibleCapture, ...offscreenCaptures];
		const chains = computeCaptureChains(allCaptures, offscreenLinks);

		const culledCtx = makeMockCtx();
		renderWorkspaceCanvas(
			culledCtx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				captureGroups: allCaptures,
				links: offscreenLinks,
				chains
			})
		);

		expect(culledCtx.save.mock.calls.length).toBe(baselineCtx.save.mock.calls.length);
		expect(culledCtx.stroke.mock.calls.length).toBe(baselineCtx.stroke.mock.calls.length);
		expect(culledCtx.roundRect.mock.calls.length).toBe(baselineCtx.roundRect.mock.calls.length);
		expect(culledCtx.fillText.mock.calls.length).toBe(0);
		expect(culledCtx.quadraticCurveTo.mock.calls.length).toBe(0);
	});

	it('keeps edge-touching capture badges and viewport-crossing links between offscreen captures visible', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;

		// Tiny capture just left of viewport whose step badge (6 + 20 = 26px) protrudes into x >= 0
		const edgeBadgeCapture = makeCapture('cap-edge-badge', -20, 100, 10, 40);
		// Two offscreen captures on opposite sides of the viewport linked across it
		const leftOff = makeCapture('cap-left', -400, 250, 120, 60);
		const rightOff = makeCapture('cap-right', 1100, 250, 120, 60);
		const links: CaptureLink[] = [
			{ id: 'link-cross', fromId: 'cap-left', toId: 'cap-right', label: '' },
			{ id: 'link-badge', fromId: 'cap-edge-badge', toId: 'cap-left', label: '' }
		];
		const captureGroups = [edgeBadgeCapture, leftOff, rightOff];
		const chains = computeCaptureChains(captureGroups, links);

		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ captureGroups, links, chains })
		);

		// Edge-touching capture badge is drawn
		expect(ctx.fillText).toHaveBeenCalledTimes(1);
		// Viewport-crossing link between leftOff and rightOff is drawn
		expect(ctx.quadraticCurveTo).toHaveBeenCalled();
	});

	it('falls back to theme defaults when --canvas-* custom properties are empty or unevaluated', () => {
		stubCanvasTheme({
			'--canvas-dot-color': '',
			'--canvas-selection-stroke': 'var(--md-sys-color-secondary)',
			'--canvas-selection-fill': 'color-mix(in oklab, red 12%, transparent)',
			'--canvas-chain-color': 'light-dark(#5d3fb8, #b594f6)'
		});
		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const c1 = makeCapture('c1', 40, 40, 120, 60);
		const c2 = makeCapture('c2', 260, 40, 120, 60);
		const links: CaptureLink[] = [{ id: 'l1', fromId: 'c1', toId: 'c2', label: '' }];
		const chains = computeCaptureChains([c1, c2], links);

		const strokeStyles: string[] = [];
		const fillStyles: string[] = [];
		ctx.stroke.mockImplementation(() => {
			strokeStyles.push(ctx.strokeStyle);
		});
		ctx.fill.mockImplementation(() => {
			fillStyles.push(ctx.fillStyle);
		});

		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				resolvedTheme: 'dark',
				captureGroups: [c1, c2],
				selectedCaptureSet: new Set(['c1']),
				links,
				chains
			})
		);

		expect(fillStyles).toContain('rgba(193, 190, 184, 0.2)');
		expect(strokeStyles).toContain('#6dcce0');
		expect(fillStyles).toContain('rgba(109, 204, 224, 0.12)');
		expect(strokeStyles).toContain('#b594f6');
	});

	it('advances offscreen shrinkAnims while skipping draw calls and without mutating caller state', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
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

		const needsMore = renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ captureGroups: [offscreenCapture], shrinkAnims: activeAnims, now })
		);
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
		const needsMoreAfter = renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ captureGroups: [offscreenCapture], shrinkAnims: activeAnims, now })
		);
		expect(needsMoreAfter).toBe(false);
		expect(activeAnims['cap-anim']).toBeDefined();
	});

	it('caches stepNumberByCaptureId by chains reference across repeated frames', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const c1 = makeCapture('c1', 100, 100);
		const c2 = makeCapture('c2', 300, 100);
		const links: CaptureLink[] = [{ id: 'l1', fromId: 'c1', toId: 'c2', label: '' }];
		const chains = computeCaptureChains([c1, c2], links);

		const iterSpy = vi.spyOn(chains[0].nodeIndexById, Symbol.iterator);

		for (let i = 0; i < 5; i++) {
			renderWorkspaceCanvas(
				ctx as unknown as CanvasRenderingContext2D,
				canvasEl,
				makeParams({ captureGroups: [c1, c2], links, chains })
			);
		}

		// Map built once for the chains reference and reused on subsequent frames
		expect(iterSpy).toHaveBeenCalledTimes(1);
		expect(ctx.fillText).toHaveBeenCalledTimes(10);
	});

	it('applies transient ctx.translate for dragged strokes and culls with shifted viewport bounds', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;

		// Stroke starts offscreen at x=-150, dragged +250 into the viewport
		const draggedIn = makeStroke('s-drag-in', -150, 100);
		// Stroke starts visible at x=100, dragged +1000 out of the viewport
		const draggedOut = makeStroke('s-drag-out', 100, 100);
		const stationary = makeStroke('s-still', 200, 200);

		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes: [draggedIn, stationary],
				draggedStrokeOffset: {
					strokeIds: new Set(['s-drag-in']),
					dx: 250,
					dy: 30
				}
			})
		);

		expect(ctx.translate).toHaveBeenCalledTimes(1);
		expect(ctx.translate).toHaveBeenCalledWith(250, 30);
		// Both draggedIn (shifted into viewport) and stationary drawn
		expect(ctx.stroke).toHaveBeenCalledTimes(2);
		// Original stroke coordinates remain untouched
		expect(draggedIn.points[0].x).toBe(-150);

		ctx.translate.mockClear();
		ctx.stroke.mockClear();
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes: [draggedOut],
				draggedStrokeOffset: {
					strokeIds: new Set(['s-drag-out']),
					dx: 1000,
					dy: 0
				}
			})
		);

		// draggedOut is shifted out of the viewport and culled
		expect(ctx.translate).not.toHaveBeenCalled();
		expect(ctx.stroke).not.toHaveBeenCalled();
	});

	it('caches the static backdrop onto an OffscreenCanvas during active drawing and invalidates on state changes', () => {
		stubCanvasTheme();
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

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const active = makeStroke('s-active', 200, 200);
		const sharedEmptySet = new Set<string>();

		const baseParams = makeParams({
			strokes: committed,
			activeStroke: active,
			selectedImageSet: sharedEmptySet,
			selectedCaptureSet: sharedEmptySet
		});

		// Frame 1: builds backdrop once, blits to main ctx, draws activeStroke on main ctx
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, baseParams);
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2); // 2 committed strokes
		expect(ctx.drawImage).toHaveBeenCalledTimes(1); // blitted backdrop
		expect(ctx.stroke).toHaveBeenCalledTimes(1); // activeStroke (2 points)

		// Frame 2: appending points to activeStroke reuses cached backdrop without redrawing committed strokes
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		active.points.push({ x: 240, y: 220, pressure: 0.5 });
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, baseParams);
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);

		// Frame 3: camera change invalidates and redraws backdrop
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 }
		});
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 4: theme change invalidates and redraws backdrop
		backdropCtx.stroke.mockClear();
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 },
			resolvedTheme: 'dark'
		});
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 5: dpr change invalidates and redraws backdrop
		backdropCtx.stroke.mockClear();
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 },
			resolvedTheme: 'dark',
			dpr: 2
		});
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 6: hoveredImageId change keeps cached backdrop valid and draws highlight in overlay
		const images: CanvasImage[] = [
			{
				id: 'img-1',
				rect: { x: 10, y: 10, width: 60, height: 40 },
				canvas: {} as HTMLCanvasElement
			}
		];
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, {
			...baseParams,
			camera: { x: 25, y: 0, zoom: 1 },
			resolvedTheme: 'dark',
			dpr: 2,
			images,
			hoveredImageId: null
		});
		backdropCtx.fillRect.mockClear();
		ctx.stroke.mockClear();
		renderWorkspaceCanvas(ctx as unknown as CanvasRenderingContext2D, canvasEl, {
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

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const nextStroke = makeStroke('s3', 200, 200);

		// Frame 1: active drawing builds the offscreen backdrop once
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, activeStroke: nextStroke })
		);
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
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, activeStroke: null })
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).not.toHaveBeenCalled(); // no full clear/rebuild
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(1); // only s3 stamped
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		expect(ctx.stroke).not.toHaveBeenCalled();

		// Frame 3: in-place stroke replacement (without baseSceneVersion) invalidates and rebuilds into reused buffer
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		committed[0] = makeStroke('s1', 65, 65);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, activeStroke: null })
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(3);

		// Frame 4: erasing a stroke invalidates and rebuilds into the same buffer
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		committed.splice(1, 1);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, activeStroke: null })
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Frame 5: baseSceneVersion increment forces rebuild even when strokes reference/length are unchanged
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, activeStroke: null, baseSceneVersion: 1 })
		);
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		committed[0] = makeStroke('s1', 80, 80);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, activeStroke: null, baseSceneVersion: 2 })
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);
	});

	it('blits cached backdrop without redrawing committed strokes during selectionRect and linkDrag frames', () => {
		stubCanvasTheme();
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

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const c1 = makeCapture('c1', 40, 40, 100, 60);
		const c2 = makeCapture('c2', 260, 40, 100, 60);

		// Initial idle frame builds the base backdrop once
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, captureGroups: [c1, c2] })
		);
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// selectionRect drag frames: 0 committed stroke redraws, blits cached backdrop, draws selection box on main ctx
		backdropCtx.stroke.mockClear();
		backdropCtx.fillRect.mockClear();
		ctx.drawImage.mockClear();
		ctx.roundRect.mockClear();
		for (let i = 1; i <= 5; i++) {
			renderWorkspaceCanvas(
				ctx as unknown as CanvasRenderingContext2D,
				canvasEl,
				makeParams({
					strokes: committed,
					captureGroups: [c1, c2],
					selectionRect: { x: 20, y: 20, width: 40 * i, height: 30 * i }
				})
			);
		}
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(5);
		expect(ctx.roundRect).toHaveBeenCalled();

		// linkDrag frames: 0 committed stroke redraws, blits cached backdrop, draws live arrow and highlights on main ctx
		ctx.drawImage.mockClear();
		ctx.quadraticCurveTo.mockClear();
		for (let i = 1; i <= 5; i++) {
			renderWorkspaceCanvas(
				ctx as unknown as CanvasRenderingContext2D,
				canvasEl,
				makeParams({
					strokes: committed,
					captureGroups: [c1, c2],
					linkDrag: {
						fromId: 'c1',
						currentWorld: { x: 160 + i * 20, y: 70 },
						targetId: i === 5 ? 'c2' : null,
						invalidTargetId: null
					}
				})
			);
		}
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(5);
		// 4 dashed frames (1 curve each) + 1 target-hovered frame (glow halo + main curve = 2)
		expect(ctx.quadraticCurveTo).toHaveBeenCalledTimes(6);
	});

	it('rebuilds backdrop once without dragged strokes, hits cache across drag frames, and rebuilds once on drag end', () => {
		stubCanvasTheme();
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

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const committed = [makeStroke('s1', 50, 50), makeStroke('s2', 120, 120)];
		const draggedStrokeIds = new Set(['s1']);

		// Initial frame allocates and populates backdrop with both strokes
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, baseSceneVersion: 0 })
		);
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);

		// Drag frame 1: rebuilds backdrop once excluding s1, blits backdrop, draws s1 on main ctx
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.translate.mockClear();
		ctx.stroke.mockClear();
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes: committed,
				baseSceneVersion: 0,
				draggedStrokeOffset: { strokeIds: draggedStrokeIds, dx: 40, dy: 20 }
			})
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(1); // only s2
		expect(ctx.drawImage).toHaveBeenCalledTimes(1); // blitted backdrop
		expect(ctx.translate).toHaveBeenCalledWith(40, 20);
		expect(ctx.stroke).toHaveBeenCalledTimes(1); // only s1

		// Subsequent drag frames (including a distinct Set with identical ids): hit cache with 0 rebuilds
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.translate.mockClear();
		ctx.stroke.mockClear();
		for (let i = 2; i <= 5; i++) {
			renderWorkspaceCanvas(
				ctx as unknown as CanvasRenderingContext2D,
				canvasEl,
				makeParams({
					strokes: committed,
					baseSceneVersion: 0,
					draggedStrokeOffset: {
						strokeIds: i === 5 ? new Set(['s1']) : draggedStrokeIds,
						dx: 40 + i * 10,
						dy: 20 + i * 5
					}
				})
			);
		}
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(4);
		expect(ctx.stroke).toHaveBeenCalledTimes(4);

		// Next non-drag frame rebuilds full scene once into the same OffscreenCanvas buffer
		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.stroke.mockClear();
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes: committed, baseSceneVersion: 1 })
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(2);
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		expect(ctx.stroke).not.toHaveBeenCalled();
	});

	it('caches static backdrop across image drags, combined drags, and hover/selection toggles with constant per-frame draw calls', () => {
		stubCanvasTheme();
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

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const strokes = Array.from({ length: 30 }, (_, i) =>
			makeStroke(`s-${i}`, 20 + (i % 6) * 100, 20 + Math.floor(i / 6) * 80)
		);
		const images: CanvasImage[] = Array.from({ length: 4 }, (_, i) => ({
			id: `img-${i}`,
			rect: { x: 40 + i * 150, y: 40, width: 100, height: 80 },
			canvas: {} as HTMLCanvasElement
		}));

		// Initial idle frame builds backdrop once with all 30 strokes and 4 images
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ strokes, images, baseSceneVersion: 0 })
		);
		expect(backdropContexts).toHaveLength(1);
		const backdropCtx = backdropContexts[0];
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(4);
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(34); // 30 strokes + 4 passive image borders

		// Toggling hoveredImageId and selectedImageSet never rebuilds backdropCache
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.stroke.mockClear();
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes,
				images,
				hoveredImageId: 'img-0',
				baseSceneVersion: 0
			})
		);
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes,
				images,
				selectedImageSet: new Set(['img-0']),
				hoveredImageId: 'img-1',
				baseSceneVersion: 0
			})
		);
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.drawImage).not.toHaveBeenCalled();
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(2); // 1 backdrop blit per frame
		expect(ctx.stroke).toHaveBeenCalledTimes(3); // 1 hover border on frame 1 + 2 borders on frame 2

		// Image-only drag: frame 1 rebuilds backdrop without img-0; subsequent frames hit cache
		const draggedImageIds = new Set(['img-0']);
		const selectedImageSet = new Set(['img-0']);
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.translate.mockClear();
		ctx.stroke.mockClear();
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes,
				images,
				selectedImageSet,
				draggedImageOffset: { imageIds: draggedImageIds, dx: 25, dy: 15 },
				baseSceneVersion: 0
			})
		);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(3); // 3 static images
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(33); // 30 strokes + 3 static image borders
		expect(ctx.drawImage).toHaveBeenCalledTimes(2); // 1 backdrop blit + 1 dragged image
		expect(ctx.translate).toHaveBeenCalledWith(25, 15);
		expect(ctx.stroke).toHaveBeenCalledTimes(2); // 1 passive border + 1 selection border

		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.stroke.mockClear();
		for (let i = 1; i <= 5; i++) {
			renderWorkspaceCanvas(
				ctx as unknown as CanvasRenderingContext2D,
				canvasEl,
				makeParams({
					strokes,
					images,
					selectedImageSet,
					draggedImageOffset: { imageIds: draggedImageIds, dx: 25 + i * 10, dy: 15 + i * 5 },
					baseSceneVersion: 0
				})
			);
		}
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.drawImage).not.toHaveBeenCalled();
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(10); // constant 2 per frame (backdrop + dragged image)
		expect(ctx.stroke).toHaveBeenCalledTimes(10); // constant 2 per frame (passive + selection border)

		// Combined stroke + image drag: rebuilds backdrop once excluding both, then hits cache with constant draws
		const draggedStrokeIds = new Set(['s-0']);
		backdropCtx.fillRect.mockClear();
		backdropCtx.drawImage.mockClear();
		backdropCtx.stroke.mockClear();
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes,
				images,
				selectedImageSet,
				draggedImageOffset: { imageIds: draggedImageIds, dx: 30, dy: 20 },
				draggedStrokeOffset: { strokeIds: draggedStrokeIds, dx: 30, dy: 20 },
				baseSceneVersion: 0
			})
		);
		expect(backdropCtx.fillRect).toHaveBeenCalledTimes(1);
		expect(backdropCtx.drawImage).toHaveBeenCalledTimes(3); // 3 static images
		expect(backdropCtx.stroke).toHaveBeenCalledTimes(32); // 29 static strokes + 3 static image borders

		backdropCtx.fillRect.mockClear();
		backdropCtx.stroke.mockClear();
		ctx.drawImage.mockClear();
		ctx.stroke.mockClear();
		for (let i = 1; i <= 4; i++) {
			renderWorkspaceCanvas(
				ctx as unknown as CanvasRenderingContext2D,
				canvasEl,
				makeParams({
					strokes,
					images,
					selectedImageSet,
					draggedImageOffset: { imageIds: draggedImageIds, dx: 30 + i * 5, dy: 20 + i * 5 },
					draggedStrokeOffset: { strokeIds: draggedStrokeIds, dx: 30 + i * 5, dy: 20 + i * 5 },
					baseSceneVersion: 0
				})
			);
		}
		expect(backdropCtx.fillRect).not.toHaveBeenCalled();
		expect(backdropCtx.stroke).not.toHaveBeenCalled();
		expect(ctx.drawImage).toHaveBeenCalledTimes(8); // 4 * (1 backdrop blit + 1 dragged image)
		expect(ctx.stroke).toHaveBeenCalledTimes(12); // 4 * (1 dragged image border + 1 dragged stroke + 1 highlight)
	});

	it('keeps activeStroke below capture borders/badges and advances shrinkAnims while blitting cached backdrop', () => {
		stubCanvasTheme();
		class MockOffscreenCanvas {
			width: number;
			height: number;
			ctx: ReturnType<typeof makeMockCtx>;
			constructor(w: number, h: number) {
				this.width = w;
				this.height = h;
				this.ctx = makeMockCtx();
			}
			getContext() {
				return this.ctx;
			}
		}
		vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);

		const callOrder: string[] = [];
		const ctx = makeMockCtx();
		ctx.lineTo.mockImplementation(() => {
			callOrder.push('activeStroke');
		});
		ctx.roundRect.mockImplementation(() => {
			callOrder.push('captureBorder');
		});
		ctx.fillText.mockImplementation(() => {
			callOrder.push('captureBadge');
		});

		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const c1 = makeCapture('c1', 40, 40, 120, 60);
		const c2 = makeCapture('c2', 260, 40, 120, 60);
		const links: CaptureLink[] = [{ id: 'l1', fromId: 'c1', toId: 'c2', label: '' }];
		const chains = computeCaptureChains([c1, c2], links);
		const now = performance.now();
		const shrinkAnims: Record<string, ShrinkAnim | undefined> = {
			c1: {
				from: { x: 20, y: 20, width: 160, height: 100 },
				to: { x: 40, y: 40, width: 120, height: 60 },
				start: now - 40,
				duration: 200
			}
		};

		const needsMore = renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				strokes: [makeStroke('s1', 50, 50)],
				activeStroke: makeStroke('s-active', 70, 70),
				captureGroups: [c1, c2],
				links,
				chains,
				shrinkAnims
			})
		);

		expect(needsMore).toBe(true);
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		const strokeIdx = callOrder.indexOf('activeStroke');
		const borderIdx = callOrder.indexOf('captureBorder');
		const badgeIdx = callOrder.indexOf('captureBadge');
		expect(strokeIdx).toBeGreaterThanOrEqual(0);
		expect(borderIdx).toBeGreaterThan(strokeIdx);
		expect(badgeIdx).toBeGreaterThan(borderIdx);
	});

	it('renders rounded border frame for undecoded visible images and invalidates backdropCache mid-stroke once decoded', () => {
		stubCanvasTheme();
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

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const pendingImage: CanvasImage = {
			id: 'img-pending',
			rect: { x: 60, y: 60, width: 140, height: 90 }
		};
		const activeStroke = makeStroke('s-active', 100, 100);

		// Frame 1: undecoded visible image draws border frame without calling drawImage on backdrop
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				images: [pendingImage],
				activeStroke,
				baseSceneVersion: 0
			})
		);
		expect(backdropContexts).toHaveLength(1);
		expect(backdropContexts[0].drawImage).not.toHaveBeenCalled();
		expect(backdropContexts[0].roundRect).toHaveBeenCalledTimes(1);
		expect(backdropContexts[0].stroke).toHaveBeenCalledTimes(1);

		// Frame 2: image decode finishes during active stroke -> new images array & bumped baseSceneVersion invalidates backdropCache
		const decodedSurface = { width: 280, height: 180 } as unknown as ImageBitmap;
		const hydratedImage: CanvasImage = { ...pendingImage, canvas: decodedSurface };
		renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({
				images: [hydratedImage],
				activeStroke,
				baseSceneVersion: 1
			})
		);
		expect(backdropContexts[0].drawImage).toHaveBeenCalledTimes(1);
		expect(backdropContexts[0].drawImage).toHaveBeenCalledWith(decodedSurface, 60, 60, 140, 90);
	});
});
