import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/camera.ts';
import type { Stroke } from '#lib/canvas/types.ts';
import { drawDotGrid, renderWorkspaceCanvas, type RenderWorkspaceParams } from './renderer.ts';
import type { CanvasImage } from './types.ts';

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
});
