import type { Camera, Stroke } from '#lib/canvas/types.ts';
import { PersistenceWriteQueue, type QueuedStateWrite } from './persistence-write-queue.ts';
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
	saveImages?: (entries: readonly CanvasImageWriteEntry[]) => Promise<string[]> | string[];
	deleteImages?: (ids: readonly string[]) => Promise<void> | void;
	loadState?: () => Promise<PersistedCanvasState | null>;
	deleteDatabase?: () => Promise<void>;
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

export class CanvasPersistenceManager {
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private hasPendingSave = false;
	private lastPersistedStrokesVersion: number | null = null;
	private pendingLegacyMigration = false;
	private readonly writeQueue: PersistenceWriteQueue;

	private readonly getState: () => PersistenceSourceState;
	private readonly debounceMs: number;
	private readonly onSaveError?: () => void;
	private readonly onImageSaveError?: () => void;
	private readonly saveImages: (
		entries: readonly CanvasImageWriteEntry[]
	) => Promise<string[]> | string[];
	private readonly deleteImages: (ids: readonly string[]) => Promise<void> | void;
	private readonly loadState: () => Promise<PersistedCanvasState | null>;
	private readonly deleteDatabase: () => Promise<void>;

	constructor(deps: CanvasPersistenceDependencies) {
		this.getState = deps.getState;
		this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
		this.onSaveError = deps.onSaveError;
		this.onImageSaveError = deps.onImageSaveError ?? deps.onSaveError;
		this.saveImages = deps.saveImages ?? saveCanvasImages;
		this.deleteImages = deps.deleteImages ?? deleteCanvasImages;
		this.loadState = deps.loadState ?? loadCanvasState;
		this.deleteDatabase = deps.deleteDatabase ?? deleteCanvasDatabase;
		this.writeQueue = new PersistenceWriteQueue({
			saveState: deps.saveState ?? saveCanvasState,
			onStateWriteComplete: (item, outcome, isCurrentEpoch) =>
				this.handleStateWriteComplete(item, outcome, isCurrentEpoch),
			onStateWriteError: (item, isCurrentEpoch) => this.handleStateWriteError(item, isCurrentEpoch)
		});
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
		void this.writeQueue.enqueueStateWrite(snapshot, strokesDirty, strokesVersion).catch(() => {});
	}

	persistImage(id: string, blob: Blob): void {
		this.persistImages([{ id, blob }]);
	}

	persistImages(entries: readonly CanvasImageWriteEntry[]): void {
		if (entries.length === 0) return;
		const copy = entries.map((entry) => ({ id: entry.id, blob: entry.blob }));
		const epoch = this.writeQueue.epoch;
		void this.writeQueue
			.enqueueWrite(async () => {
				const savedIds = await this.saveImages(copy);
				if (epoch !== this.writeQueue.epoch) return;
				const savedSet = new Set(savedIds);
				if (copy.some((entry) => !savedSet.has(entry.id))) {
					this.onImageSaveError?.();
				}
			})
			.catch(() => {
				if (epoch !== this.writeQueue.epoch) return;
				this.onImageSaveError?.();
			});
	}

	removeImages(ids: readonly string[]): void {
		if (ids.length === 0) return;
		const copy = [...ids];
		void this.writeQueue
			.enqueueWrite(async () => {
				await this.deleteImages(copy);
			})
			.catch(() => {});
	}

	private handleStateWriteComplete(
		item: QueuedStateWrite,
		outcome: boolean | void,
		isCurrentEpoch: boolean
	): void {
		if (!isCurrentEpoch) return;
		if (outcome === false) {
			if (item.strokesDirty) {
				this.lastPersistedStrokesVersion = null;
			}
			this.onSaveError?.();
			return;
		}
		if (item.strokesDirty) {
			this.pendingLegacyMigration = false;
			if (item.strokesVersion !== null) {
				this.lastPersistedStrokesVersion = item.strokesVersion;
			}
		}
	}

	private handleStateWriteError(item: QueuedStateWrite, isCurrentEpoch: boolean): void {
		if (!isCurrentEpoch) return;
		if (item.strokesDirty) {
			this.lastPersistedStrokesVersion = null;
		}
		this.onSaveError?.();
	}

	markStrokesPersisted(): void {
		if (this.pendingLegacyMigration) {
			return;
		}
		const version = this.getState().strokesVersion;
		if (typeof version === 'number') {
			this.lastPersistedStrokesVersion = version;
		}
	}

	async loadHydratedState(): Promise<HydratedCanvasState | null> {
		const saved = await this.loadState();
		if (!saved) {
			this.pendingLegacyMigration = false;
			return null;
		}
		const hasContent =
			saved.strokes.length > 0 || saved.captures.length > 0 || saved.images.length > 0;
		if (!hasContent) {
			this.pendingLegacyMigration = false;
			return null;
		}

		this.pendingLegacyMigration = Boolean(saved.loadedFromLegacy);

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
			captureGroups: saved.captures.map(hydratePersistedCapture)
		};
	}

	async clearAllAndDeleteDatabase(): Promise<void> {
		this.writeQueue.advanceEpoch();
		this.cancelPendingSave();
		this.hasPendingSave = false;
		this.lastPersistedStrokesVersion = null;
		this.pendingLegacyMigration = false;
		await this.writeQueue.enqueueWrite(() => this.deleteDatabase());
	}
}
