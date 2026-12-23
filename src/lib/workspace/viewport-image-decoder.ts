import { screenToWorld } from '#lib/canvas/camera.ts';
import {
	closeImageSurfaceIfBitmap,
	decodeImageBlob,
	isImageSurfaceReady,
	type DecodedImageSurface
} from '#lib/canvas/export.ts';
import { rectsIntersect } from '#lib/canvas/geometry.ts';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import type { CanvasImage } from './types.ts';

export const DEFAULT_PREFETCH_MARGIN_PX = 200;
export const DEFAULT_MAX_CONCURRENCY = 2;

export interface ViewportImageDecoderDependencies {
	getImageBlob: (imageId: string) => Blob | undefined;
	onDecoded: (imageId: string, blob: Blob, surface: DecodedImageSurface) => boolean;
	decodeBlob?: (blob: Blob) => Promise<DecodedImageSurface>;
	maxConcurrency?: number;
	prefetchMarginPx?: number;
}

interface PendingDecodeItem {
	id: string;
	blob: Blob;
	inViewport: boolean;
	distanceSq: number;
}

function rectCenterDistanceSq(rect: Rect, cx: number, cy: number): number {
	const dx = rect.x + rect.width / 2 - cx;
	const dy = rect.y + rect.height / 2 - cy;
	return dx * dx + dy * dy;
}

export class ViewportImageDecoder {
	private readonly getImageBlob: (imageId: string) => Blob | undefined;
	private readonly onDecoded: (
		imageId: string,
		blob: Blob,
		surface: DecodedImageSurface
	) => boolean;
	private readonly decodeBlob: (blob: Blob) => Promise<DecodedImageSurface>;
	private readonly maxConcurrency: number;
	private readonly prefetchMarginPx: number;

	private generation = 0;
	private disposed = false;
	private pendingQueue: PendingDecodeItem[] = [];
	private inFlightIds = new Set<string>();
	private failedBlobs = new WeakSet<Blob>();

	constructor(deps: ViewportImageDecoderDependencies) {
		this.getImageBlob = deps.getImageBlob;
		this.onDecoded = deps.onDecoded;
		this.decodeBlob = deps.decodeBlob ?? decodeImageBlob;
		this.maxConcurrency = Math.max(1, deps.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY);
		this.prefetchMarginPx = Math.max(0, deps.prefetchMarginPx ?? DEFAULT_PREFETCH_MARGIN_PX);
	}

	syncViewport(
		images: readonly CanvasImage[],
		camera: Camera,
		viewportWidth: number,
		viewportHeight: number
	): void {
		if (this.disposed || images.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
			this.pendingQueue = [];
			return;
		}

		const topLeft = screenToWorld(0, 0, camera);
		const bottomRight = screenToWorld(viewportWidth, viewportHeight, camera);
		const viewportRect: Rect = {
			x: topLeft.x,
			y: topLeft.y,
			width: bottomRight.x - topLeft.x,
			height: bottomRight.y - topLeft.y
		};

		const marginWorld = camera.zoom > 0 ? this.prefetchMarginPx / camera.zoom : 0;
		const prefetchRect: Rect = {
			x: viewportRect.x - marginWorld,
			y: viewportRect.y - marginWorld,
			width: viewportRect.width + marginWorld * 2,
			height: viewportRect.height + marginWorld * 2
		};

		const centerX = viewportRect.x + viewportRect.width / 2;
		const centerY = viewportRect.y + viewportRect.height / 2;

		const nextPending: PendingDecodeItem[] = [];
		for (const img of images) {
			if (img.rect.width <= 0 || img.rect.height <= 0) continue;
			if (isImageSurfaceReady(img.canvas)) continue;
			const blob = this.getImageBlob(img.id);
			if (!blob || this.failedBlobs.has(blob)) continue;
			if (this.inFlightIds.has(img.id)) continue;
			if (!rectsIntersect(img.rect, prefetchRect)) continue;

			nextPending.push({
				id: img.id,
				blob,
				inViewport: rectsIntersect(img.rect, viewportRect),
				distanceSq: rectCenterDistanceSq(img.rect, centerX, centerY)
			});
		}

		nextPending.sort((a, b) => {
			if (a.inViewport !== b.inViewport) return a.inViewport ? -1 : 1;
			return a.distanceSq - b.distanceSq;
		});

		this.pendingQueue = nextPending;
		this.pump();
	}

	reset(): void {
		this.generation += 1;
		this.pendingQueue = [];
		this.inFlightIds.clear();
	}

	dispose(): void {
		this.disposed = true;
		this.reset();
	}

	private pump(): void {
		while (
			!this.disposed &&
			this.inFlightIds.size < this.maxConcurrency &&
			this.pendingQueue.length > 0
		) {
			const next = this.pendingQueue.shift();
			if (!next || this.inFlightIds.has(next.id)) continue;
			this.startDecode(next);
		}
	}

	private startDecode(item: PendingDecodeItem): void {
		const generation = this.generation;
		this.inFlightIds.add(item.id);

		void this.decodeBlob(item.blob)
			.then((surface) => {
				if (this.disposed || this.generation !== generation) {
					closeImageSurfaceIfBitmap(surface);
					return;
				}
				const accepted = this.onDecoded(item.id, item.blob, surface);
				if (!accepted) {
					closeImageSurfaceIfBitmap(surface);
				}
			})
			.catch(() => {
				if (!this.disposed && this.generation === generation) {
					this.failedBlobs.add(item.blob);
				}
			})
			.finally(() => {
				if (this.generation === generation) {
					this.inFlightIds.delete(item.id);
					this.pump();
				}
			});
	}
}
