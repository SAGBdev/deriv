import { compressCanvasForStorage, decodeImageBlobToCanvas } from '#lib/canvas/export.ts';
import type { Camera, Stroke } from '#lib/canvas/types.ts';
import {
	deleteCanvasDatabase,
	deleteCanvasImages,
	loadCanvasState,
	saveCanvasImages,
	saveCanvasState,
	type CanvasImageWriteEntry,
	type PersistedCanvasState,
	type PersistedCaptureGroup,
	type SaveCanvasStateInput,
	type SaveCanvasStateOptions
} from './storage.ts';
import type { CanvasImage, CaptureGroup } from './types.ts';

export interface PersistenceSourceState {
	camera: Camera;
	strokes: readonly Stroke[];
	strokesVersion?: number;
	images: readonly CanvasImage[];
	captureGroups: readonly CaptureGroup[];
}

export interface HydratedCanvasState {
	camera: Camera;
	strokes: Stroke[];
	images: CanvasImage[];
	imageBlobs: Map<string, Blob>;
	captureGroups: CaptureGroup[];
	loadedFromLegacy?: boolean;
}

export interface CanvasPersistenceDependencies {
	getState: () => PersistenceSourceState;
	debounceMs?: number;
	saveState?: (
		snapshot: SaveCanvasStateInput,
		options?: SaveCanvasStateOptions
	) => Promise<boolean | void> | boolean | void;
	onSaveError?: () => void;
	onImageSaveError?: () => void;
	saveImage?: (id: string, blob: Blob) => Promise<boolean> | boolean;
	saveImages?: (entries: readonly CanvasImageWriteEntry[]) => Promise<string[]> | string[];
	deleteImage?: (id: string) => Promise<void> | void;
	deleteImages?: (ids: readonly string[]) => Promise<void> | void;
	loadState?: () => Promise<PersistedCanvasState | null>;
	deleteDatabase?: () => Promise<void>;
	decodeImageBlob?: (blob: Blob) => Promise<HTMLCanvasElement>;
}

const DEFAULT_DEBOUNCE_MS = 350;

function hydratePersistedCapture(item: PersistedCaptureGroup): CaptureGroup {
	return {
		id: item.id,
		rect: { ...item.rect },
		modelLabel: item.modelLabel,
		modelOverride: item.modelOverride ? { ...item.modelOverride } : null,
		latex: item.latex,
		ocrNote: item.ocrNote,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false
	};
}

interface QueuedStateWrite {
	kind: 'state';
	snapshot: SaveCanvasStateInput;
	strokesDirty: boolean;
	strokesVersion: number | null;
	epoch: number;
	resolve: () => void;
	reject: (err: unknown) => void;
}

interface QueuedOtherWrite {
	kind: 'other';
	task: () => Promise<void> | void;
	resolve: () => void;
	reject: (err: unknown) => void;
}

type QueuedWrite = QueuedStateWrite | QueuedOtherWrite;

export class CanvasPersistenceManager {
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private hasPendingSave = false;
	private lastPersistedStrokesVersion: number | null = null;
	private writeEpoch = 0;
	private writeQueue: QueuedWrite[] = [];
	private writeInFlight = false;

	private readonly getState: () => PersistenceSourceState;
	private readonly debounceMs: number;
	private readonly saveState: (
		snapshot: SaveCanvasStateInput,
		options?: SaveCanvasStateOptions
	) => Promise<boolean | void> | boolean | void;
	private readonly onSaveError?: () => void;
	private readonly onImageSaveError?: () => void;
	private readonly saveImages: (
		entries: readonly CanvasImageWriteEntry[]
	) => Promise<string[]> | string[];
	private readonly deleteImages: (ids: readonly string[]) => Promise<void> | void;
	private readonly loadState: () => Promise<PersistedCanvasState | null>;
	private readonly deleteDatabase: () => Promise<void>;
	private readonly decodeImageBlob: (blob: Blob) => Promise<HTMLCanvasElement>;

	constructor(deps: CanvasPersistenceDependencies) {
		this.getState = deps.getState;
		this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
		this.saveState = deps.saveState ?? saveCanvasState;
		this.onSaveError = deps.onSaveError;
		this.onImageSaveError = deps.onImageSaveError ?? deps.onSaveError;
		if (deps.saveImages) {
			this.saveImages = deps.saveImages;
		} else if (deps.saveImage) {
			const saveOne = deps.saveImage;
			this.saveImages = async (entries) => {
				const saved: string[] = [];
				for (const entry of entries) {
					if (await saveOne(entry.id, entry.blob)) {
						saved.push(entry.id);
					}
				}
				return saved;
			};
		} else {
			this.saveImages = saveCanvasImages;
		}
		if (deps.deleteImages) {
			this.deleteImages = deps.deleteImages;
		} else if (deps.deleteImage) {
			const deleteOne = deps.deleteImage;
			this.deleteImages = async (ids) => {
				for (const id of ids) {
					await deleteOne(id);
				}
			};
		} else {
			this.deleteImages = deleteCanvasImages;
		}
		this.loadState = deps.loadState ?? loadCanvasState;
		this.deleteDatabase = deps.deleteDatabase ?? deleteCanvasDatabase;
		this.decodeImageBlob = deps.decodeImageBlob ?? decodeImageBlobToCanvas;
	}

	cancelPendingSave(): void {
		if (this.saveTimer !== null) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
	}

	schedulePersist(): void {
		this.hasPendingSave = true;
		this.cancelPendingSave();
		this.saveTimer = setTimeout(() => {
			this.saveTimer = null;
			this.flush();
		}, this.debounceMs);
	}

	flush(): void {
		if (!this.hasPendingSave) return;
		this.hasPendingSave = false;
		this.cancelPendingSave();

		const state = this.getState();
		const hasExplicitVersion = typeof state.strokesVersion === 'number';
		const strokesVersion = hasExplicitVersion ? (state.strokesVersion ?? null) : null;
		const strokesDirty =
			!hasExplicitVersion ||
			this.lastPersistedStrokesVersion === null ||
			strokesVersion !== this.lastPersistedStrokesVersion;
		const snapshot: SaveCanvasStateInput = {
			camera: state.camera,
			strokes: strokesDirty ? [...state.strokes] : [],
			captures: state.captureGroups,
			imageRefs: state.images.map(({ id, rect }) => ({ id, rect }))
		};
		void this.enqueueStateWrite(snapshot, strokesDirty, strokesVersion).catch(() => {});
	}

	private enqueueStateWrite(
		snapshot: SaveCanvasStateInput,
		strokesDirty: boolean,
		strokesVersion: number | null
	): Promise<void> {
		const tail = this.writeQueue[this.writeQueue.length - 1];
		if (tail?.kind === 'state') {
			tail.snapshot = strokesDirty ? snapshot : { ...snapshot, strokes: tail.snapshot.strokes };
			tail.strokesDirty = tail.strokesDirty || strokesDirty;
			if (strokesDirty) {
				tail.strokesVersion = strokesVersion;
			}
			return Promise.resolve();
		}
		return new Promise<void>((resolve, reject) => {
			this.writeQueue.push({
				kind: 'state',
				snapshot,
				strokesDirty,
				strokesVersion,
				epoch: this.writeEpoch,
				resolve,
				reject
			});
			if (!this.writeInFlight) {
				this.drainWriteQueue();
			}
		});
	}

	persistImage(id: string, blob: Blob): void {
		this.persistImages([{ id, blob }]);
	}

	persistImages(entries: readonly CanvasImageWriteEntry[]): void {
		if (entries.length === 0) return;
		const copy = entries.map((entry) => ({ id: entry.id, blob: entry.blob }));
		const epoch = this.writeEpoch;
		void this.enqueueWrite(async () => {
			const savedIds = await this.saveImages(copy);
			if (epoch !== this.writeEpoch) return;
			const savedSet = new Set(savedIds);
			if (copy.some((entry) => !savedSet.has(entry.id))) {
				this.onImageSaveError?.();
			}
		}).catch(() => {
			if (epoch !== this.writeEpoch) return;
			this.onImageSaveError?.();
		});
	}

	removeImages(ids: readonly string[]): void {
		if (ids.length === 0) return;
		const copy = [...ids];
		void this.enqueueWrite(async () => {
			await this.deleteImages(copy);
		}).catch(() => {});
	}

	private enqueueWrite(task: () => Promise<void> | void): Promise<void> {
		return new Promise<void>((resolve, reject) => {
			this.writeQueue.push({ kind: 'other', task, resolve, reject });
			if (!this.writeInFlight) {
				this.drainWriteQueue();
			}
		});
	}

	private handleStateWriteComplete(item: QueuedStateWrite, outcome: boolean | void): void {
		if (item.epoch !== this.writeEpoch) return;
		if (outcome === false) {
			if (item.strokesDirty) {
				this.lastPersistedStrokesVersion = null;
			}
			this.onSaveError?.();
			return;
		}
		if (item.strokesDirty && item.strokesVersion !== null) {
			this.lastPersistedStrokesVersion = item.strokesVersion;
		}
	}

	private handleStateWriteError(item: QueuedStateWrite): void {
		if (item.epoch !== this.writeEpoch) return;
		if (item.strokesDirty) {
			this.lastPersistedStrokesVersion = null;
		}
		this.onSaveError?.();
	}

	private drainWriteQueue(): void {
		const next = this.writeQueue.shift();
		if (!next) {
			this.writeInFlight = false;
			return;
		}
		this.writeInFlight = true;
		let result: Promise<boolean | void> | boolean | void;
		try {
			result =
				next.kind === 'state'
					? this.saveState(next.snapshot, { strokesDirty: next.strokesDirty })
					: next.task();
		} catch (err) {
			if (next.kind === 'state') {
				this.handleStateWriteError(next);
			}
			next.reject(err);
			this.drainWriteQueue();
			return;
		}
		if (result instanceof Promise) {
			void result.then(
				(outcome) => {
					if (next.kind === 'state') {
						this.handleStateWriteComplete(next, outcome);
					}
					next.resolve();
					this.drainWriteQueue();
				},
				(err: unknown) => {
					if (next.kind === 'state') {
						this.handleStateWriteError(next);
					}
					next.reject(err);
					this.drainWriteQueue();
				}
			);
		} else {
			if (next.kind === 'state') {
				this.handleStateWriteComplete(next, result);
			}
			next.resolve();
			this.drainWriteQueue();
		}
	}

	markStrokesPersisted(): void {
		const version = this.getState().strokesVersion;
		if (typeof version === 'number') {
			this.lastPersistedStrokesVersion = version;
		}
	}

	async loadHydratedState(): Promise<HydratedCanvasState | null> {
		const saved = await this.loadState();
		if (!saved) return null;
		const hasContent =
			saved.strokes.length > 0 || saved.captures.length > 0 || saved.images.length > 0;
		if (!hasContent) return null;

		const images: CanvasImage[] = [];
		const imageBlobs = new Map<string, Blob>();
		for (const item of saved.images) {
			images.push({ id: item.id, rect: { ...item.rect } });
			imageBlobs.set(item.id, item.blob);
		}

		return {
			camera: saved.camera,
			strokes: saved.strokes,
			images,
			imageBlobs,
			captureGroups: saved.captures.map(hydratePersistedCapture),
			...(saved.loadedFromLegacy ? { loadedFromLegacy: true } : {})
		};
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
		this.writeEpoch += 1;
		this.cancelPendingSave();
		this.hasPendingSave = false;
		this.lastPersistedStrokesVersion = null;
		await this.enqueueWrite(() => this.deleteDatabase());
	}
}
