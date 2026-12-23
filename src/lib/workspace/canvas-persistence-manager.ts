import { compressCanvasForStorage, decodeImageBlobToCanvas } from '#lib/canvas/export.ts';
import {
	deleteCanvasDatabase,
	getStorageEpoch,
	loadCanvasState,
	saveCanvasSlices,
	type PersistedCanvasState,
	type SaveCanvasSlicesInput,
	type StorageSlice
} from './storage.ts';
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
	getImageBlob: (id: string) => Blob | undefined;
	captureGroups: readonly CaptureGroup[];
	links: readonly CaptureLink[];
}

export interface HydratedCanvasState {
	camera: Camera;
	strokes: Stroke[];
	images: CanvasImage[];
	imageBlobs: Map<string, Blob>;
	captureGroups: CaptureGroup[];
	links: CaptureLink[];
}

export interface DocumentChange {
	dirtyStrokeIds?: readonly string[];
	deletedStrokeIds?: readonly string[];
	dirtyImageIds?: readonly string[];
	deletedImageIds?: readonly string[];
	slices?: readonly StorageSlice[];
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
	private writeQueue: Array<{
		task: () => Promise<void> | void;
		resolve: () => void;
		reject: (err: unknown) => void;
	}> = [];
	private writeInFlight = false;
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

	private enqueueWrite(task: () => Promise<void> | void): Promise<void> {
		return new Promise<void>((resolve, reject) => {
			this.writeQueue.push({ task, resolve, reject });
			if (!this.writeInFlight) {
				this.drainWriteQueue();
			}
		});
	}

	private drainWriteQueue(): void {
		const next = this.writeQueue.shift();
		if (!next) {
			this.writeInFlight = false;
			return;
		}
		this.writeInFlight = true;
		let result: Promise<void> | void;
		try {
			result = next.task();
		} catch (err) {
			next.reject(err);
			this.drainWriteQueue();
			return;
		}
		if (result && typeof result.then === 'function') {
			void result.then(
				() => {
					next.resolve();
					this.drainWriteQueue();
				},
				(err: unknown) => {
					next.reject(err);
					this.drainWriteQueue();
				}
			);
		} else {
			next.resolve();
			this.drainWriteQueue();
		}
	}

	flush(): void {
		this.cancelPendingSave();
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
						payload.images = serializeImages(state.images, state.getImageBlob);
					} else {
						const dirtyImages: CanvasImage[] = [];
						const order: string[] = [];
						const sizesById: Record<string, number> = {};
						for (const img of state.images) {
							const blob = state.getImageBlob(img.id);
							if (blob && blob.size > 0) {
								order.push(img.id);
								sizesById[img.id] = blob.size;
								if (this.dirtyImageIds[img.id]) {
									dirtyImages.push(img);
								}
							}
						}
						payload.imageDelta = {
							put: serializeImages(dirtyImages, state.getImageBlob),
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

		const epoch = getStorageEpoch();
		void this.enqueueWrite(() => {
			if (epoch !== getStorageEpoch()) return;
			return this.saveSlices(payload);
		}).catch(() => {});
	}

	async loadHydratedState(): Promise<HydratedCanvasState | null> {
		const saved = await this.loadState();
		if (!saved) return null;
		const hasSavedContent =
			saved.strokes.length > 0 || saved.captures.length > 0 || saved.images.length > 0;
		if (!hasSavedContent) return null;

		const restoredImages: CanvasImage[] = [];
		const imageBlobs = new Map<string, Blob>();
		for (const item of saved.images) {
			restoredImages.push({
				id: item.id,
				rect: { ...item.rect }
			});
			imageBlobs.set(item.id, item.blob);
		}
		const restoredCaptures = saved.captures.map((item) => hydratePersistedCapture(item));

		return {
			camera: saved.camera,
			strokes: saved.strokes,
			images: restoredImages,
			imageBlobs,
			captureGroups: restoredCaptures,
			links: saved.links.map((l) => ({ ...l }))
		};
	}

	applyDocumentChange(change: DocumentChange): void {
		const slices = new Set<StorageSlice>(change.slices);
		if (change.dirtyStrokeIds && change.dirtyStrokeIds.length > 0) {
			this.markStrokesDirty(change.dirtyStrokeIds);
			slices.add('strokes');
		}
		if (change.deletedStrokeIds && change.deletedStrokeIds.length > 0) {
			this.markStrokesDeleted(change.deletedStrokeIds);
			slices.add('strokes');
		}
		if (change.dirtyImageIds && change.dirtyImageIds.length > 0) {
			this.markImagesDirty(change.dirtyImageIds);
			slices.add('images');
		}
		if (change.deletedImageIds && change.deletedImageIds.length > 0) {
			this.markImagesDeleted(change.deletedImageIds);
			slices.add('images');
		}
		if (slices.size > 0) {
			this.schedulePersist(...slices);
		}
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
		await this.enqueueWrite(() => this.deleteDatabase());
	}
}
