import { screenToWorld } from '#lib/canvas/camera.ts';
import type { Camera } from '#lib/canvas/types.ts';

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

export class DotGridRenderer {
	private cachedDotTile: CachedDotTile | null = null;
	private patternCache = new WeakMap<CanvasRenderingContext2D, CachedDotPattern>();

	private getOrCreateDotTile(
		dotColor: string,
		tilePx: number,
		radiusPx: number
	): HTMLCanvasElement | OffscreenCanvas | null {
		if (
			this.cachedDotTile &&
			this.cachedDotTile.dotColor === dotColor &&
			this.cachedDotTile.tilePx === tilePx &&
			this.cachedDotTile.radiusPx === radiusPx
		) {
			return this.cachedDotTile.canvas;
		}

		let tileCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
		let tileCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
		if (typeof OffscreenCanvas !== 'undefined') {
			const el = new OffscreenCanvas(tilePx, tilePx);
			tileCanvas = el;
			tileCtx = el.getContext('2d');
		} else if (typeof document !== 'undefined') {
			const el = document.createElement('canvas');
			el.width = tilePx;
			el.height = tilePx;
			tileCanvas = el;
			tileCtx = el.getContext('2d');
		}
		if (!tileCanvas || !tileCtx) return null;

		tileCtx.clearRect(0, 0, tilePx, tilePx);
		tileCtx.fillStyle = dotColor;
		tileCtx.beginPath();
		tileCtx.arc(tilePx / 2, tilePx / 2, radiusPx, 0, Math.PI * 2);
		tileCtx.fill();

		if (this.cachedDotTile) {
			this.cachedDotTile.canvas.width = 0;
			this.cachedDotTile.canvas.height = 0;
		}
		this.cachedDotTile = { dotColor, tilePx, radiusPx, canvas: tileCanvas };
		return tileCanvas;
	}

	private getOrCreateDotPattern(
		ctx: CanvasRenderingContext2D,
		dotColor: string,
		tilePx: number,
		radiusPx: number
	): CanvasPattern | null {
		if (typeof ctx.createPattern !== 'function' || typeof DOMMatrix === 'undefined') {
			return null;
		}

		const cached = this.patternCache.get(ctx);
		if (
			cached &&
			cached.dotColor === dotColor &&
			cached.tilePx === tilePx &&
			cached.radiusPx === radiusPx
		) {
			return cached.pattern;
		}

		const tileCanvas = this.getOrCreateDotTile(dotColor, tilePx, radiusPx);
		if (!tileCanvas) return null;

		const pattern = ctx.createPattern(tileCanvas, 'repeat');
		if (!pattern || typeof pattern.setTransform !== 'function') {
			return null;
		}

		this.patternCache.set(ctx, { dotColor, tilePx, radiusPx, pattern });
		return pattern;
	}

	draw(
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
		const pattern = this.getOrCreateDotPattern(ctx, dotColor, tilePx, radiusPx);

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

	reset(): void {
		if (this.cachedDotTile) {
			this.cachedDotTile.canvas.width = 0;
			this.cachedDotTile.canvas.height = 0;
			this.cachedDotTile = null;
		}
		this.patternCache = new WeakMap<CanvasRenderingContext2D, CachedDotPattern>();
	}

	dispose(): void {
		this.reset();
	}
}
