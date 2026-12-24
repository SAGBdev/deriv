import { compressCanvasForStorage, decodeImageBlobToCanvas } from '#lib/canvas/export.ts';
import type { Camera, Stroke } from '#lib/canvas/types.ts';
import {
	deleteCanvasDatabase,
	deleteCanvasImage,
	loadCanvasState,
	saveCanvasImage,
	saveCanvasState,
	type PersistedCanvasState,
	type PersistedCaptureGroup,
	type SaveCanvasStateInput
} from './storage.ts';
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
	imageBlobs: Map<string, Blob>;
	captureGroups: CaptureGroup[];
	links: CaptureLink[];
}

export interface CanvasPersistenceDependencies {
	getState: () => PersistenceSourceState;
	debounceMs?: number;
	saveState?: (snapshot: SaveCanvasStateInput) => Promise<void> | void;
	saveImage?: (id: string, blob: Blob) => Promise<boolean> | boolean;
	deleteImage?: (id: string) => Promise<void> | void;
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
		comment: item.comment ?? '',
		ocrNote: item.ocrNote,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false
	};
}

export class CanvasPersistenceManager {
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private hasPendingSave = false;
	private writeQueue: Array<{
		task: () => Promise<void> | void;
		resolve: () => void;
		reject: (err: unknown) => void;
	}> = [];
	private writeInFlight = false;

	private readonly getState: () => PersistenceSourceState;
	private readonly debounceMs: number;
	private readonly saveState: (snapshot: SaveCanvasStateInput) => Promise<void> | void;
	private readonly saveImage: (id: string, blob: Blob) => Promise<boolean> | boolean;
	private readonly deleteImage: (id: string) => Promise<void> | void;
	private readonly loadState: () => Promise<PersistedCanvasState | null>;
	private readonly deleteDatabase: () => Promise<void>;
	private readonly decodeImageBlob: (blob: Blob) => Promise<HTMLCanvasElement>;

	constructor(deps: CanvasPersistenceDependencies) {
		this.getState = deps.getState;
		this.debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
		this.saveState = deps.saveState ?? saveCanvasState;
		this.saveImage = deps.saveImage ?? saveCanvasImage;
		this.deleteImage = deps.deleteImage ?? deleteCanvasImage;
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
		const snapshot: SaveCanvasStateInput = {
			camera: state.camera,
			strokes: [...state.strokes],
			captures: state.captureGroups,
			links: state.links,
			imageRefs: state.images.map(({ id, rect }) => ({ id, rect }))
		};
		void this.enqueueWrite(() => this.saveState(snapshot)).catch(() => {});
	}

	persistImage(id: string, blob: Blob): void {
		void this.enqueueWrite(async () => {
			await this.saveImage(id, blob);
		}).catch(() => {});
	}

	removeImages(ids: readonly string[]): void {
		if (ids.length === 0) return;
		const copy = [...ids];
		void this.enqueueWrite(async () => {
			for (const id of copy) {
				await this.deleteImage(id);
			}
		}).catch(() => {});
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
			links: saved.links.map((l) => ({ ...l }))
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
		this.cancelPendingSave();
		this.hasPendingSave = false;
		await this.enqueueWrite(() => this.deleteDatabase());
	}
}
