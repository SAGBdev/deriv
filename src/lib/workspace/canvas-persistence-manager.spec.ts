import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCanvasState, type SaveCanvasSlicesInput } from './storage.ts';
import {
	CanvasPersistenceManager,
	type PersistenceSourceState
} from './canvas-persistence-manager.ts';
import { createTestImage, createTestStroke } from './test-helpers.ts';

const makeStroke = (id: string) => createTestStroke(id, 0, 0);
const makeImage = (id: string) => createTestImage(id, 10, 20, { width: 100, height: 50 });

describe('CanvasPersistenceManager', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('coalesces debounced slice saves and emits stroke and image deltas', () => {
		const savedPayloads: SaveCanvasSlicesInput[] = [];
		const s1 = makeStroke('s1');
		const s2 = makeStroke('s2');
		const blob1 = new Blob(['png-bytes']);
		const img1 = makeImage('img1');
		const blobs = new Map<string, Blob>([['img1', blob1]]);

		const state: PersistenceSourceState = {
			camera: { x: 10, y: 20, zoom: 1.5 },
			strokes: [s1, s2],
			images: [img1],
			getImageBlob: (id) => blobs.get(id),
			captureGroups: [],
			links: []
		};

		const persistence = new CanvasPersistenceManager({
			getState: () => state,
			debounceMs: 350,
			saveSlices: (payload) => {
				savedPayloads.push(payload);
			}
		});

		persistence.markStrokesDirty(['s2']);
		persistence.markStrokesDeleted(['s0']);
		persistence.markImagesDirty(['img1']);
		persistence.markImagesDeleted(['img0']);
		persistence.schedulePersist('strokes');
		vi.advanceTimersByTime(200);
		persistence.schedulePersist('images', 'camera');
		vi.advanceTimersByTime(349);
		expect(savedPayloads).toHaveLength(0);

		vi.advanceTimersByTime(1);
		expect(savedPayloads).toHaveLength(1);
		expect(savedPayloads[0].camera).toEqual({ x: 10, y: 20, zoom: 1.5 });
		expect(savedPayloads[0].strokeDelta).toEqual({
			put: [s2],
			deleteIds: ['s0'],
			order: ['s1', 's2']
		});
		expect(savedPayloads[0].imageDelta).toEqual({
			put: [{ id: 'img1', rect: img1.rect, blob: blob1 }],
			deleteIds: ['img0'],
			order: ['img1'],
			sizesById: { img1: blob1.size }
		});
	});

	it('performs full sync when schedulePersist is called with no slices', () => {
		const savedPayloads: SaveCanvasSlicesInput[] = [];
		const s1 = makeStroke('s1');
		const blob1 = new Blob(['data']);
		const img1 = makeImage('img1');
		const blobs = new Map<string, Blob>([['img1', blob1]]);

		const persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [s1],
				images: [img1],
				getImageBlob: (id) => blobs.get(id),
				captureGroups: [],
				links: []
			}),
			saveSlices: (payload) => {
				savedPayloads.push(payload);
			}
		});

		persistence.schedulePersist();
		vi.advanceTimersByTime(350);

		expect(savedPayloads).toHaveLength(1);
		expect(savedPayloads[0].strokes).toEqual([s1]);
		expect(savedPayloads[0].images).toEqual([{ id: 'img1', rect: img1.rect, blob: blob1 }]);
		expect(savedPayloads[0].captures).toEqual([]);
		expect(savedPayloads[0].links).toEqual([]);
		expect(savedPayloads[0].camera).toEqual({ x: 0, y: 0, zoom: 1 });
	});

	it('cancels pending saves and deletes database on clearAllAndDeleteDatabase', async () => {
		const saveSlices = vi.fn();
		const deleteDatabase = vi.fn(async () => {});
		const persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [],
				images: [],
				getImageBlob: () => undefined,
				captureGroups: [],
				links: []
			}),
			saveSlices,
			deleteDatabase
		});

		persistence.markStrokesDirty(['s1']);
		persistence.schedulePersist('strokes');
		await persistence.clearAllAndDeleteDatabase();
		vi.advanceTimersByTime(500);

		expect(saveSlices).not.toHaveBeenCalled();
		expect(deleteDatabase).toHaveBeenCalledTimes(1);
	});

	it('hydrates saved state with lightweight image placeholders without eager decoding', async () => {
		const blob1 = new Blob(['ok']);
		const blob2 = new Blob(['second']);
		const decodeImageBlob = vi.fn(() => Promise.reject(new Error('should not decode eagerly')));

		const persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [],
				images: [],
				getImageBlob: () => undefined,
				captureGroups: [],
				links: []
			}),
			loadState: () =>
				Promise.resolve({
					camera: { x: 5, y: 6, zoom: 2 },
					strokes: [makeStroke('s1')],
					captures: [],
					links: [{ id: 'l1', fromId: 'a', toId: 'b', label: '' }],
					images: [
						{ id: 'img-1', rect: { x: 0, y: 0, width: 10, height: 10 }, blob: blob1 },
						{ id: 'img-2', rect: { x: 500, y: 500, width: 20, height: 20 }, blob: blob2 }
					],
					updatedAt: 1
				}),
			decodeImageBlob
		});

		const hydrated = await persistence.loadHydratedState();
		expect(hydrated).not.toBeNull();
		expect(hydrated!.camera).toEqual({ x: 5, y: 6, zoom: 2 });
		expect(hydrated!.strokes).toHaveLength(1);
		expect(hydrated!.images).toHaveLength(2);
		expect(hydrated!.images[0]).toEqual({
			id: 'img-1',
			rect: { x: 0, y: 0, width: 10, height: 10 }
		});
		expect(hydrated!.images[0].canvas).toBeUndefined();
		expect(hydrated!.imageBlobs.get('img-1')).toBe(blob1);
		expect(hydrated!.imageBlobs.get('img-2')).toBe(blob2);
		expect(decodeImageBlob).not.toHaveBeenCalled();
	});

	it('applies unified document changes for dirty/deleted strokes, images, and slices', () => {
		const savedPayloads: SaveCanvasSlicesInput[] = [];
		const s1 = makeStroke('s1');
		const img1 = makeImage('img1');
		const blob1 = new Blob(['img']);
		const blobs = new Map<string, Blob>([['img1', blob1]]);

		const persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [s1],
				images: [img1],
				getImageBlob: (id) => blobs.get(id),
				captureGroups: [],
				links: []
			}),
			saveSlices: (payload) => {
				savedPayloads.push(payload);
			}
		});

		persistence.applyDocumentChange({
			dirtyStrokeIds: ['s1'],
			deletedStrokeIds: ['s0'],
			dirtyImageIds: ['img1'],
			deletedImageIds: ['img0'],
			slices: ['captures', 'links']
		});
		vi.advanceTimersByTime(350);

		expect(savedPayloads).toHaveLength(1);
		expect(savedPayloads[0].strokeDelta).toEqual({
			put: [s1],
			deleteIds: ['s0'],
			order: ['s1']
		});
		expect(savedPayloads[0].imageDelta).toEqual({
			put: [{ id: 'img1', rect: img1.rect, blob: blob1 }],
			deleteIds: ['img0'],
			order: ['img1'],
			sizesById: { img1: blob1.size }
		});
		expect(savedPayloads[0].captures).toEqual([]);
		expect(savedPayloads[0].links).toEqual([]);

		// Empty change is a no-op
		savedPayloads.length = 0;
		persistence.applyDocumentChange({});
		vi.advanceTimersByTime(350);
		expect(savedPayloads).toHaveLength(0);
	});

	it('serializes overlapping flushes and clearAllAndDeleteDatabase in FIFO order', async () => {
		const events: string[] = [];
		let releaseFirstSave!: () => void;
		let saveCall = 0;

		const persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [],
				images: [],
				getImageBlob: () => undefined,
				captureGroups: [],
				links: []
			}),
			saveSlices: () => {
				saveCall += 1;
				const callNum = saveCall;
				events.push(`save-${callNum}-start`);
				if (callNum === 1) {
					return new Promise<void>((resolve) => {
						releaseFirstSave = () => {
							events.push(`save-${callNum}-end`);
							resolve();
						};
					});
				}
				events.push(`save-${callNum}-end`);
				return Promise.resolve();
			},
			deleteDatabase: () => {
				events.push('delete-start');
				events.push('delete-end');
				return Promise.resolve();
			}
		});

		persistence.schedulePersist('camera');
		persistence.flush();
		persistence.schedulePersist('captures');
		persistence.flush();
		const clearPromise = persistence.clearAllAndDeleteDatabase();

		// Let microtasks run — save 2 and delete must wait for save 1
		await Promise.resolve();
		await Promise.resolve();
		expect(events).toEqual(['save-1-start']);

		releaseFirstSave();
		await clearPromise;

		expect(events).toEqual([
			'save-1-start',
			'save-1-end',
			'save-2-start',
			'save-2-end',
			'delete-start',
			'delete-end'
		]);
	});

	it('skips queued flushes that were enqueued before clearCanvasState', async () => {
		const savedPayloads: SaveCanvasSlicesInput[] = [];
		let releaseFirstSave!: () => void;

		const persistence = new CanvasPersistenceManager({
			getState: () => ({
				camera: { x: 0, y: 0, zoom: 1 },
				strokes: [],
				images: [],
				getImageBlob: () => undefined,
				captureGroups: [],
				links: []
			}),
			saveSlices: (payload) => {
				savedPayloads.push(payload);
				if (savedPayloads.length === 1) {
					return new Promise<void>((resolve) => {
						releaseFirstSave = resolve;
					});
				}
				return Promise.resolve();
			}
		});

		persistence.schedulePersist('camera');
		persistence.flush();
		persistence.schedulePersist('captures');
		persistence.flush();

		await clearCanvasState();
		releaseFirstSave();
		await Promise.resolve();
		await Promise.resolve();

		expect(savedPayloads).toHaveLength(1);
		expect(savedPayloads[0].captures).toBeUndefined();
	});
});
