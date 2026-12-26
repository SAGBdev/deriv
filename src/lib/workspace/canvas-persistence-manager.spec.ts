import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import {
	CanvasPersistenceManager,
	type PersistenceSourceState
} from './canvas-persistence-manager.ts';
import type { SaveCanvasStateInput } from './storage.ts';

function makeStroke(id: string): Stroke {
	return {
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x: 0, y: 0, width: 10, height: 10 },
		points: [{ x: 0, y: 0, pressure: 0.5 }]
	};
}

function makeSourceState(overrides?: Partial<PersistenceSourceState>): PersistenceSourceState {
	return {
		camera: { x: 10, y: 20, zoom: 1.5 },
		strokes: [makeStroke('s1')],
		images: [{ id: 'img-1', rect: { x: 5, y: 15, width: 100, height: 60 } }],
		captureGroups: [
			{
				id: 'c1',
				rect: { x: 0, y: 0, width: 80, height: 40 },
				modelLabel: 'Mock',
				modelOverride: null,
				latex: 'x + 1',
				ocrNote: null,
				ocrError: 'err',
				ocrProgress: { status: 'loading', message: 'Loading' },
				isRecognizing: true
			}
		],
		...overrides
	};
}

describe('CanvasPersistenceManager', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('coalesces rapid schedulePersist calls into one debounced saveState call with imageRefs', async () => {
		vi.useFakeTimers();
		const savedSnapshots: SaveCanvasStateInput[] = [];
		const state = makeSourceState();
		const manager = new CanvasPersistenceManager({
			getState: () => state,
			debounceMs: 100,
			saveState: (snapshot) => {
				savedSnapshots.push(snapshot);
			}
		});

		manager.schedulePersist();
		vi.advanceTimersByTime(50);
		state.camera = { x: 42, y: 84, zoom: 2 };
		manager.schedulePersist();
		vi.advanceTimersByTime(99);
		expect(savedSnapshots).toHaveLength(0);

		vi.advanceTimersByTime(1);
		await Promise.resolve();
		expect(savedSnapshots).toHaveLength(1);
		expect(savedSnapshots[0]).toEqual({
			camera: { x: 42, y: 84, zoom: 2 },
			strokes: state.strokes,
			captures: state.captureGroups,
			imageRefs: [{ id: 'img-1', rect: { x: 5, y: 15, width: 100, height: 60 } }]
		});
	});

	it('treats flush as a no-op when no save is pending and flushes immediately when pending', async () => {
		const saveState = vi.fn();
		const manager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			debounceMs: 1000,
			saveState
		});

		manager.flush();
		await Promise.resolve();
		expect(saveState).not.toHaveBeenCalled();

		manager.schedulePersist();
		manager.flush();
		await Promise.resolve();
		expect(saveState).toHaveBeenCalledTimes(1);

		manager.flush();
		await Promise.resolve();
		expect(saveState).toHaveBeenCalledTimes(1);
	});

	it('enqueues persistImage, removeImages, flush, and clearAllAndDeleteDatabase in FIFO order', async () => {
		const order: string[] = [];
		let releaseFirst!: () => void;
		const firstGate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		const manager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			saveState: async () => {
				order.push('saveState:start');
				await firstGate;
				order.push('saveState:end');
			},
			saveImage: (id) => {
				order.push(`saveImage:${id}`);
				return true;
			},
			deleteImage: (id) => {
				order.push(`deleteImage:${id}`);
			},
			deleteDatabase: () => {
				order.push('deleteDatabase');
				return Promise.resolve();
			}
		});

		manager.schedulePersist();
		manager.flush();
		manager.persistImage('img-1', new Blob([new Uint8Array(8)], { type: 'image/webp' }));
		manager.removeImages(['img-2', 'img-3']);
		const deletePromise = manager.clearAllAndDeleteDatabase();

		expect(order).toEqual(['saveState:start']);
		releaseFirst();
		await deletePromise;

		expect(order).toEqual([
			'saveState:start',
			'saveState:end',
			'saveImage:img-1',
			'deleteImage:img-2',
			'deleteImage:img-3',
			'deleteDatabase'
		]);
	});

	it('batches persistImages and removeImages into single queued tasks', async () => {
		const saveImages = vi.fn(() => ['img-1', 'img-2']);
		const deleteImages = vi.fn();
		const manager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			saveImages,
			deleteImages
		});

		const blob1 = new Blob([new Uint8Array(8)], { type: 'image/webp' });
		const blob2 = new Blob([new Uint8Array(16)], { type: 'image/webp' });
		manager.persistImages([
			{ id: 'img-1', blob: blob1 },
			{ id: 'img-2', blob: blob2 }
		]);
		manager.removeImages(['img-3', 'img-4']);
		await vi.waitFor(() => {
			expect(deleteImages).toHaveBeenCalledTimes(1);
		});

		expect(saveImages).toHaveBeenCalledTimes(1);
		expect(saveImages).toHaveBeenCalledWith([
			{ id: 'img-1', blob: blob1 },
			{ id: 'img-2', blob: blob2 }
		]);
		expect(deleteImages).toHaveBeenCalledWith(['img-3', 'img-4']);
	});

	it('cancels pending debounced saves on clearAllAndDeleteDatabase', async () => {
		vi.useFakeTimers();
		const saveState = vi.fn();
		const deleteDatabase = vi.fn().mockResolvedValue(undefined);
		const manager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			debounceMs: 100,
			saveState,
			deleteDatabase
		});

		manager.schedulePersist();
		await manager.clearAllAndDeleteDatabase();
		vi.advanceTimersByTime(500);
		await Promise.resolve();

		expect(deleteDatabase).toHaveBeenCalledTimes(1);
		expect(saveState).not.toHaveBeenCalled();
	});

	it('hydrates captures, strokes, camera, and image blobs, and returns null when empty', async () => {
		const blob = new Blob([new Uint8Array(16)], { type: 'image/webp' });
		const emptyManager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			loadState: () =>
				Promise.resolve({
					camera: { x: 0, y: 0, zoom: 1 },
					strokes: [],
					captures: [],
					images: [],
					updatedAt: Date.now()
				})
		});
		expect(await emptyManager.loadHydratedState()).toBeNull();

		const nullManager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			loadState: () => Promise.resolve(null)
		});
		expect(await nullManager.loadHydratedState()).toBeNull();

		const manager = new CanvasPersistenceManager({
			getState: () => makeSourceState(),
			loadState: () =>
				Promise.resolve({
					camera: { x: 12, y: 24, zoom: 1.2 },
					strokes: [makeStroke('s1')],
					captures: [
						{
							id: 'c1',
							rect: { x: 1, y: 2, width: 30, height: 40 },
							modelLabel: 'Texify',
							modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' },
							latex: 'a+b',
							ocrNote: 'note'
						}
					],
					images: [{ id: 'img-1', rect: { x: 5, y: 6, width: 70, height: 80 }, blob }],
					updatedAt: 1234
				})
		});

		const hydrated = await manager.loadHydratedState();
		expect(hydrated).not.toBeNull();
		expect(hydrated?.camera).toEqual({ x: 12, y: 24, zoom: 1.2 });
		expect(hydrated?.strokes).toEqual([makeStroke('s1')]);
		expect(hydrated?.images).toEqual([
			{ id: 'img-1', rect: { x: 5, y: 6, width: 70, height: 80 } }
		]);
		expect(hydrated?.imageBlobs.get('img-1')).toBe(blob);
		expect(hydrated?.captureGroups).toEqual([
			{
				id: 'c1',
				rect: { x: 1, y: 2, width: 30, height: 40 },
				modelLabel: 'Texify',
				modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' },
				latex: 'a+b',
				ocrNote: 'note',
				ocrError: null,
				ocrProgress: null,
				isRecognizing: false
			}
		]);
	});
});
