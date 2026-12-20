import { compressCanvasForStorage, decodeImageBlobToCanvas } from '#lib/canvas/export.ts';
import {
	deleteCanvasDatabase,
	loadCanvasState,
	saveCanvasSlices,
	type PersistedCanvasImage,
	type PersistedCanvasState,
	type SaveCanvasSlicesInput,
	type StorageSlice
} from '#lib/canvas/storage.ts';
import type { Camera, Stroke } from '#lib/canvas/types.ts';
import {
	hydratePersistedCapture,
	serializeCaptures,
	serializeImages,
	serializeLinks
} from './persistence-codec.ts';
import type { CanvasImage, CaptureGroup, CaptureLink } from './types.ts';

export interface PersistenceSourceState {
	camera: Camera;
	strokes: readonly Stroke[];
	images: readonly CanvasImage[];
	captureGroups: readonly CaptureGroup[];
	links: readonly CaptureLink[];
}

export interface HydratedCanvasState {
	camera: Camera;
	strokes: Stroke[];
	images: CanvasImage[];
	captureGroups: CaptureGroup[];
	links: CaptureLink[];
}

export interface CanvasPersistenceDependencies {
	getState: () => PersistenceSourceState;
	debounceMs?: number;
	saveSlices?: (payload: SaveCanvasSlicesInput) => Promise<void> | void;
	loadState?: () => Promise<PersistedCanvasState | null>;
	deleteDatabase?: () => Promise<void>;
	decodeImageBlob?: (blob: Blob) => Promise<HTMLCanvasElement>;
}

const DEFAULT_DEBOUNCE_MS = 350;

export class CanvasPersistenceManager {
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private dirtySlices: Partial<Record<StorageSlice, true>> = {};
	private dirtyStrokeIds: Record<string, true> = {};
	private deletedStrokeIds: Record<string, true> = {};
	private fullStrokeSync = false;
	private dirtyImageIds: Record<string, true> = {};
	private deletedImageIds: Record<string, true> = {};
	private fullImageSync = false;

	private readonly getState: () => PersistenceSourceState;
	private readonly debounceMs: number;
	private readonly saveSlices: (payload: SaveCanvasSlicesInput) => Promise<void> | void;
	private readonly loadState: () => Promise<PersistedCanvasState | null>;
	private readonly deleteDatabase: () => Promise<void>;
	private readonly decodeImageBlob: (blob: Blob) => Promise<HTMLCanvasElement>;

	constructor(deps: CanvasPersistenceDependencies) {
		this.getState = deps.getState;
		this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
		this.saveSlices = deps.saveSlices ?? saveCanvasSlices;
		this.loadState = deps.loadState ?? loadCanvasState;
		this.deleteDatabase = deps.deleteDatabase ?? deleteCanvasDatabase;
		this.decodeImageBlob = deps.decodeImageBlob ?? decodeImageBlobToCanvas;
	}

	markStrokesDirty(ids: Iterable<string>): void {
		for (const id of ids) {
			this.dirtyStrokeIds[id] = true;
			delete this.deletedStrokeIds[id];
		}
	}

	markStrokesDeleted(ids: Iterable<string>): void {
		for (const id of ids) {
			this.deletedStrokeIds[id] = true;
			delete this.dirtyStrokeIds[id];
		}
	}

	markImagesDirty(ids: Iterable<string>): void {
		for (const id of ids) {
			this.dirtyImageIds[id] = true;
			delete this.deletedImageIds[id];
		}
	}

	markImagesDeleted(ids: Iterable<string>): void {
		for (const id of ids) {
			this.deletedImageIds[id] = true;
			delete this.dirtyImageIds[id];
		}
	}

	clearDirtyTracking(): void {
		this.dirtySlices = {};
		this.dirtyStrokeIds = {};
		this.deletedStrokeIds = {};
		this.fullStrokeSync = false;
		this.dirtyImageIds = {};
		this.deletedImageIds = {};
		this.fullImageSync = false;
	}

	cancelPendingSave(): void {
		if (this.saveTimer !== null) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
	}

	schedulePersist(...slices: StorageSlice[]): void {
		if (slices.length === 0) {
			this.dirtySlices.camera = true;
			this.dirtySlices.strokes = true;
			this.dirtySlices.captures = true;
			this.dirtySlices.links = true;
			this.dirtySlices.images = true;
			this.fullStrokeSync = true;
			this.fullImageSync = true;
		} else {
			for (const slice of slices) {
				this.dirtySlices[slice] = true;
			}
		}

		this.cancelPendingSave();
		this.saveTimer = setTimeout(() => {
			this.saveTimer = null;
			this.flush();
		}, this.debounceMs);
	}

	flush(): void {
		const toSave = Object.keys(this.dirtySlices) as StorageSlice[];
		this.dirtySlices = {};
		if (toSave.length === 0) return;

		const state = this.getState();
		const payload: SaveCanvasSlicesInput = {};

		for (const slice of toSave) {
			switch (slice) {
				case 'camera':
					payload.camera = state.camera;
					break;
				case 'strokes':
					if (this.fullStrokeSync) {
						payload.strokes = [...state.strokes];
					} else {
						const putStrokes: Stroke[] = [];
						for (const stroke of state.strokes) {
							if (this.dirtyStrokeIds[stroke.id]) {
								putStrokes.push(stroke);
							}
						}
						payload.strokeDelta = {
							put: putStrokes,
							deleteIds: Object.keys(this.deletedStrokeIds),
							order: state.strokes.map((s) => s.id)
						};
					}
					this.dirtyStrokeIds = {};
					this.deletedStrokeIds = {};
					this.fullStrokeSync = false;
					break;
				case 'captures':
					payload.captures = serializeCaptures(state.captureGroups);
					break;
				case 'links':
					payload.links = serializeLinks(state.links);
					break;
				case 'images':
					if (this.fullImageSync) {
						payload.images = serializeImages(state.images);
					} else {
						const dirtyImages: CanvasImage[] = [];
						const order: string[] = [];
						const sizesById: Record<string, number> = {};
						for (const img of state.images) {
							if (img.persistedBlob && img.persistedBlob.size > 0) {
								order.push(img.id);
								sizesById[img.id] = img.persistedBlob.size;
								if (this.dirtyImageIds[img.id]) {
									dirtyImages.push(img);
								}
							}
						}
						payload.imageDelta = {
							put: serializeImages(dirtyImages),
							deleteIds: Object.keys(this.deletedImageIds),
							order,
							sizesById
						};
					}
					this.dirtyImageIds = {};
					this.deletedImageIds = {};
					this.fullImageSync = false;
					break;
			}
		}

		void this.saveSlices(payload);
	}

	async loadHydratedState(): Promise<HydratedCanvasState | null> {
		const saved = await this.loadState();
		if (!saved) return null;
		const hasSavedContent =
			saved.strokes.length > 0 || saved.captures.length > 0 || saved.images.length > 0;
		if (!hasSavedContent) return null;

		const restoredImages = (
			await Promise.all(saved.images.map((item) => this.hydrateImage(item)))
		).filter((item): item is CanvasImage => item !== null);
		const restoredCaptures = saved.captures.map((item) => hydratePersistedCapture(item));

		return {
			camera: saved.camera,
			strokes: saved.strokes,
			images: restoredImages,
			captureGroups: restoredCaptures,
			links: saved.links.map((l) => ({ ...l }))
		};
	}

	applyRestoreDiffs(
		strokeDiff: { changedIds: readonly string[]; removedIds: readonly string[] },
		imageDiff: { changedIds: readonly string[]; removedIds: readonly string[] }
	): void {
		if (strokeDiff.changedIds.length > 0) this.markStrokesDirty(strokeDiff.changedIds);
		if (strokeDiff.removedIds.length > 0) this.markStrokesDeleted(strokeDiff.removedIds);
		if (imageDiff.changedIds.length > 0) this.markImagesDirty(imageDiff.changedIds);
		if (imageDiff.removedIds.length > 0) this.markImagesDeleted(imageDiff.removedIds);
		this.schedulePersist('strokes', 'images', 'captures', 'links');
	}

	persistDeleteSelection(result: {
		removedStrokeIds: readonly string[];
		removedImageIds: readonly string[];
		deletedCapturesCount: number;
		linksChanged: boolean;
	}): void {
		const dirty: StorageSlice[] = [];
		if (result.removedStrokeIds.length > 0) {
			this.markStrokesDeleted(result.removedStrokeIds);
			dirty.push('strokes');
		}
		if (result.deletedCapturesCount > 0) dirty.push('captures');
		if (result.removedImageIds.length > 0) {
			this.markImagesDeleted(result.removedImageIds);
			dirty.push('images');
		}
		if (result.linksChanged) dirty.push('links');
		if (dirty.length > 0) this.schedulePersist(...dirty);
	}

	persistPasteBundle(pasted: {
		strokes: readonly Stroke[];
		images: readonly CanvasImage[];
		captureGroups: readonly CaptureGroup[];
		links: readonly CaptureLink[];
	}): void {
		const dirty: StorageSlice[] = [];
		if (pasted.strokes.length > 0) {
			this.markStrokesDirty(pasted.strokes.map((s) => s.id));
			dirty.push('strokes');
		}
		if (pasted.images.length > 0) {
			this.markImagesDirty(pasted.images.map((i) => i.id));
			dirty.push('images');
		}
		if (pasted.captureGroups.length > 0) dirty.push('captures');
		if (pasted.links.length > 0) dirty.push('links');
		if (dirty.length > 0) this.schedulePersist(...dirty);
	}

	persistNudge(movedStrokeIds: readonly string[]): void {
		if (movedStrokeIds.length > 0) {
			this.markStrokesDirty(movedStrokeIds);
			this.schedulePersist('captures', 'strokes');
		} else {
			this.schedulePersist('captures');
		}
	}

	persistCaptureDelete(linksChanged: boolean): void {
		if (linksChanged) {
			this.schedulePersist('captures', 'links');
		} else {
			this.schedulePersist('captures');
		}
	}

	persistClearDocument(
		removedStrokeIds: readonly string[],
		removedImageIds: readonly string[]
	): void {
		if (removedStrokeIds.length > 0) this.markStrokesDeleted(removedStrokeIds);
		if (removedImageIds.length > 0) this.markImagesDeleted(removedImageIds);
		this.schedulePersist('strokes', 'images', 'captures', 'links');
	}

	decodeImage(blob: Blob): Promise<HTMLCanvasElement> {
		return this.decodeImageBlob(blob);
	}

	compressImageInBackground(
		canvas: HTMLCanvasElement,
		sourceBlob: Blob | undefined,
		onReady: (blob: Blob) => void
	): void {
		void compressCanvasForStorage(canvas)
			.then((blob) => onReady(blob))
			.catch(() => {
				if (sourceBlob) onReady(sourceBlob);
			});
	}

	async clearAllAndDeleteDatabase(): Promise<void> {
		this.cancelPendingSave();
		this.clearDirtyTracking();
		await this.deleteDatabase();
	}

	private async hydrateImage(item: PersistedCanvasImage): Promise<CanvasImage | null> {
		try {
			const canvas = await this.decodeImageBlob(item.blob);
			return {
				id: item.id,
				rect: { ...item.rect },
				canvas,
				persistedBlob: item.blob
			};
		} catch {
			return null;
		}
	}
}
