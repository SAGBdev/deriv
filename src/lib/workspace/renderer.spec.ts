import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/camera.ts';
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
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
}

function stubCanvasTheme() {
	const getComputedStyleMock = vi.fn(() => ({
		backgroundColor: '#f4f3f1',
		color: '#171614',
		caretColor: 'rgba(0,0,0,0.2)',
		accentColor: '#0b6884',
		textDecorationColor: 'rgba(11,104,132,0.12)',
		outlineColor: '#5d3fb8',
		getPropertyValue: () => '12px'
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
		const getComputedStyleMock = vi.fn(() => ({
			backgroundColor: '#f4f3f1',
			color: '#171614',
			caretColor: 'rgba(0,0,0,0.2)',
			accentColor: '#0b6884',
			textDecorationColor: 'rgba(11,104,132,0.12)',
			outlineColor: '#5d3fb8',
			getPropertyValue: () => '12px'
		}));
		vi.stubGlobal('getComputedStyle', getComputedStyleMock);

		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;

		const visibleStroke = makeStroke('s-vis', 100, 100);
		const edgeStroke = makeStroke('s-edge', 804, 100); // bounds.x = 800, touches right viewport edge
		const offscreenStroke = makeStroke('s-off', 2000, 2000);
		const activeOffscreen = makeStroke('s-active', 3000, 3000);

		const visibleImage = {
			id: 'img-vis',
			rect: { x: 50, y: 50, width: 100, height: 80 },
			canvas: {} as HTMLCanvasElement
		} as CanvasImage;
		const offscreenImage = {
			id: 'img-off',
			rect: { x: 1500, y: 1500, width: 100, height: 80 },
			canvas: {} as HTMLCanvasElement
		} as CanvasImage;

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
		const getComputedStyleMock = vi.fn(() => ({
			backgroundColor: '#f4f3f1',
			color: '#171614',
			caretColor: 'rgba(0,0,0,0.2)',
			accentColor: '#0b6884',
			textDecorationColor: 'rgba(11,104,132,0.12)',
			outlineColor: '#5d3fb8',
			getPropertyValue: () => '12px'
		}));
		vi.stubGlobal('getComputedStyle', getComputedStyleMock);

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

	it('advances and cleans up offscreen shrinkAnims while skipping draw calls', () => {
		stubCanvasTheme();
		const ctx = makeMockCtx();
		const canvasEl = { width: 800, height: 600 } as unknown as HTMLCanvasElement;
		const offscreenCapture = makeCapture('cap-anim', 3000, 3000, 120, 60);

		const now = performance.now();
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
			makeParams({ captureGroups: [offscreenCapture], shrinkAnims: activeAnims })
		);
		expect(needsMore).toBe(true);
		expect(activeAnims['cap-anim']).toBeDefined();
		expect(ctx.roundRect).not.toHaveBeenCalled();

		// Expired animation is cleaned up and returns false
		activeAnims['cap-anim'] = {
			from: { x: 2980, y: 2980, width: 160, height: 100 },
			to: { x: 3000, y: 3000, width: 120, height: 60 },
			start: now - 500,
			duration: 200
		};
		const needsMoreAfter = renderWorkspaceCanvas(
			ctx as unknown as CanvasRenderingContext2D,
			canvasEl,
			makeParams({ captureGroups: [offscreenCapture], shrinkAnims: activeAnims })
		);
		expect(needsMoreAfter).toBe(false);
		expect(activeAnims['cap-anim']).toBeUndefined();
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
	});
});
