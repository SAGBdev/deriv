import { describe, expect, it, vi } from 'vitest';
import { CanvasDocumentState, diffImages } from './canvas-document-state.svelte.ts';
import { createTestCaptureGroup, createTestImage, createTestStroke } from './test-helpers.ts';

const makeStroke = createTestStroke;
const makeGroup = createTestCaptureGroup;
const makeImage = (id: string, x: number, y: number) =>
	createTestImage(id, x, y, { width: 80, height: 40 });

describe('CanvasDocumentState', () => {
	it('keeps strokeCount synced across all stroke mutations without manual counter updates', () => {
		const doc = new CanvasDocumentState();
		expect(doc.strokeCount).toBe(0);
		expect(doc.hasContent).toBe(false);

		const s1 = makeStroke('s1', 0, 0);
		const s2 = makeStroke('s2', 50, 50);
		const s3 = makeStroke('s3', 100, 100);

		doc.addStroke(s1);
		expect(doc.strokeCount).toBe(1);
		expect(doc.hasContent).toBe(true);

		doc.appendStrokes([s2, s3]);
		expect(doc.strokeCount).toBe(3);

		doc.removeStrokesByIds({ s2: true });
		expect(doc.strokeCount).toBe(2);
		expect(doc.strokes.map((s) => s.id)).toEqual(['s1', 's3']);

		doc.setStrokes([s1]);
		expect(doc.strokeCount).toBe(1);

		const removed = doc.clearStrokes();
		expect(removed).toEqual(['s1']);
		expect(doc.strokeCount).toBe(0);
		expect(doc.hasContent).toBe(false);
	});

	it('supports undo/redo with accurate stroke and image snapshot diffing', () => {
		const doc = new CanvasDocumentState();
		const s1 = makeStroke('s1', 10, 10);
		const img1 = makeImage('i1', 0, 0);
		doc.addStroke(s1);
		doc.addImage(img1);

		doc.pushUndoSnapshot();
		const s2 = makeStroke('s2', 40, 40);
		doc.addStroke(s2);
		doc.images[0].rect = { x: 25, y: 15, width: 80, height: 40 };

		const undoResult = doc.undo({
			selectedCaptureIds: [],
			selectedImageIds: ['i1']
		});
		expect(undoResult).not.toBeNull();
		expect(undoResult!.imageDiff.changedIds).toEqual(['i1']);
		expect(doc.strokeCount).toBe(1);
		expect(doc.undoCount).toBe(0);
		expect(doc.redoCount).toBe(1);

		const redoResult = doc.redo({
			selectedCaptureIds: [],
			selectedImageIds: ['i1']
		});
		expect(redoResult).not.toBeNull();
		expect(redoResult!.imageDiff.changedIds).toEqual(['i1']);
		expect(doc.strokeCount).toBe(2);
		expect(doc.undoCount).toBe(1);
		expect(doc.redoCount).toBe(0);
	});

	it('diffs images accurately for modified and removed records', () => {
		const img1 = makeImage('img1', 0, 0);
		const img2 = makeImage('img2', 10, 10);
		const img1Updated = makeImage('img1', 5, 0);
		expect(diffImages([img1, img2], [img1Updated])).toEqual({
			changedIds: ['img1'],
			removedIds: ['img2']
		});
	});

	it('stores image blobs in a registry across undo/redo, clones on paste, and evicts unreferenced IDs', () => {
		const doc = new CanvasDocumentState();
		const img = makeImage('i1', 0, 0);
		doc.addImage(img);
		doc.pushUndoSnapshot();
		doc.images[0].rect = { x: 50, y: 50, width: 80, height: 40 };

		const blob = new Blob(['compressed']);
		expect(doc.setImageBlobIfReferenced('i1', blob)).toBe('live');
		expect(doc.getImageBlob('i1')).toBe(blob);

		// Undo preserves blob lookup without mutating snapshots
		doc.undo({ selectedCaptureIds: [], selectedImageIds: [] });
		expect(doc.getImageBlob('i1')).toBe(blob);

		// Redo still sees the same blob
		doc.redo({ selectedCaptureIds: [], selectedImageIds: [] });
		expect(doc.getImageBlob('i1')).toBe(blob);

		// Copy, delete live image, and paste: pasted image gets its own cloned registry entry
		expect(
			doc.copySelection({
				selectedImageSet: new Set(['i1']),
				selectedCaptureIds: []
			})
		).toBe(true);
		doc.deleteSelection({
			selectedCaptureIds: [],
			selectedImageSet: new Set(['i1'])
		});
		expect(doc.images).toHaveLength(0);
		// Still referenced by undo snapshot and clipboard bundle
		expect(doc.getImageBlob('i1')).toBe(blob);

		const pasted = doc.pasteCopiedCaptures({ x: 100, y: 100, width: 80, height: 40 });
		expect(pasted).not.toBeNull();
		expect(pasted!.images).toHaveLength(1);
		expect(pasted!.images[0].id).not.toBe('i1');
		expect(doc.getImageBlob(pasted!.images[0].id)).toBe(blob);

		// Non-referenced IDs are rejected and not stored
		expect(doc.setImageBlobIfReferenced('missing-id', new Blob(['x']))).toBe('none');
		expect(doc.getImageBlob('missing-id')).toBeUndefined();

		// Full clear evicts all entries
		doc.clearDocument(true);
		expect(doc.getImageBlob('i1')).toBeUndefined();
		expect(doc.getImageBlob(pasted!.images[0].id)).toBeUndefined();
	});

	it('evicts blob entries when image is only dropped after clearing document history', () => {
		const doc = new CanvasDocumentState();
		const img = makeImage('temp-img', 0, 0);
		doc.addImage(img);
		doc.setImageBlob('temp-img', new Blob(['temp']));
		expect(doc.getImageBlob('temp-img')).toBeInstanceOf(Blob);

		// Soft clear without history still evicts because no snapshot/clipboard references temp-img
		doc.clearDocument(false);
		expect(doc.getImageBlob('temp-img')).toBeUndefined();
	});

	it('nudges captures and translates contained strokes with undo support', () => {
		const doc = new CanvasDocumentState();
		const g1 = makeGroup('g1', 100, 100);
		const inside = makeStroke('s1', 110, 110);
		doc.addCaptureGroup(g1);
		doc.setStrokes([inside]);

		const res = doc.nudgeCapture('g1', 20, -10);
		expect(res.moved).toBe(true);
		expect(res.movedStrokeIds).toEqual(['s1']);
		expect(doc.captureGroups[0].rect.x).toBe(120);
		expect(doc.strokes[0].points[0].x).toBe(130);

		doc.undo({ selectedCaptureIds: [], selectedImageIds: [] });
		expect(doc.captureGroups[0].rect.x).toBe(100);
		expect(doc.strokes[0].points[0].x).toBe(110);
	});

	it('attaches decoded surfaces across live/history/clipboard and closes bitmaps only when unreferenced', () => {
		const doc = new CanvasDocumentState();
		const blob = new Blob(['img']);
		doc.addImage({ id: 'i1', rect: { x: 0, y: 0, width: 80, height: 40 } });
		doc.setImageBlob('i1', blob);
		doc.pushUndoSnapshot();
		expect(doc.copySelection({ selectedImageSet: new Set(['i1']), selectedCaptureIds: [] })).toBe(
			true
		);

		const close = vi.fn();
		const bitmap = { width: 160, height: 80, close } as unknown as ImageBitmap;
		const prevImagesRef = doc.images;
		const prevVersion = doc.baseSceneVersion;

		expect(doc.attachDecodedImageSurface('i1', blob, bitmap)).toBe(true);
		expect(doc.images).not.toBe(prevImagesRef);
		expect(doc.baseSceneVersion).toBe(prevVersion + 1);
		expect(doc.images[0].canvas).toBe(bitmap);

		// Replacing blob rejects stale attach without mutating state
		const staleBitmap = { width: 10, height: 10, close: vi.fn() } as unknown as ImageBitmap;
		expect(doc.attachDecodedImageSurface('i1', new Blob(['other']), staleBitmap)).toBe(false);

		// Soft clear keeps bitmap alive because undo snapshot and clipboard still reference it
		doc.clearDocument(false);
		expect(close).not.toHaveBeenCalled();

		// Full clear releases the bitmap once
		doc.clearDocument(true);
		expect(close).toHaveBeenCalledTimes(1);
	});

	it('pushes an undo snapshot on deleteCaptureGroup and ignores missing IDs', () => {
		const doc = new CanvasDocumentState();
		const g1 = makeGroup('g1', 10, 10);
		const g2 = makeGroup('g2', 200, 10);
		doc.addCaptureGroup(g1);
		doc.addCaptureGroup(g2);

		expect(doc.deleteCaptureGroup('missing')).toBe(false);
		expect(doc.undoCount).toBe(0);

		expect(doc.deleteCaptureGroup('g1')).toBe(true);
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g2']);
		expect(doc.undoCount).toBe(1);

		const restored = doc.undo({
			selectedCaptureIds: [],
			selectedImageIds: []
		});
		expect(restored).not.toBeNull();
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g1', 'g2']);
	});

	it('nudges an image together with attached captures and strokes, and supports undo', () => {
		const doc = new CanvasDocumentState();
		const img = makeImage('img-1', 100, 100);
		const cap = makeGroup('cap-1', 110, 105, { width: 40, height: 20 });
		const stroke = makeStroke('s-1', 115, 110);
		doc.addImage(img);
		doc.addCaptureGroup(cap);
		doc.addStroke(stroke);

		const versionBefore = doc.baseSceneVersion;
		const res = doc.nudgeImage('img-1', 20, -10);
		expect(res).toEqual({
			moved: true,
			movedStrokeIds: ['s-1'],
			movedCapturesCount: 1
		});
		expect(doc.images[0].rect).toMatchObject({ x: 120, y: 90 });
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 130, y: 95 });
		expect(doc.strokes[0].bounds).toMatchObject({
			x: stroke.bounds.x + 20,
			y: stroke.bounds.y - 10
		});
		expect(doc.baseSceneVersion).toBeGreaterThan(versionBefore);

		const undone = doc.undo({
			selectedCaptureIds: [],
			selectedImageIds: ['img-1']
		});
		expect(undone).not.toBeNull();
		expect(doc.images[0].rect).toMatchObject({ x: 100, y: 100 });
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 110, y: 105 });
	});

	it('reorders captures up and down, no-ops at boundaries without undo snapshots, skips unlisted captures, and supports undo/redo', () => {
		const doc = new CanvasDocumentState();
		const g1 = makeGroup('g1', 0, 0);
		const g2 = makeGroup('g2', 100, 0);
		const g3 = makeGroup('g3', 200, 0);
		const g4 = makeGroup('g4', 300, 0);
		doc.applyRestoredState({ strokes: [], images: [], captureGroups: [g1, g2, g3, g4] });

		// Boundary and invalid ID no-ops push no undo snapshots
		expect(doc.reorderCapture('missing', 'up')).toBe(false);
		expect(doc.reorderCapture('g1', 'up')).toBe(false);
		expect(doc.reorderCapture('g4', 'down')).toBe(false);
		expect(doc.undoCount).toBe(0);

		// Reorder adjacent listed capture skipping unlisted g2
		const listed = new Set(['g1', 'g3', 'g4']);
		expect(doc.reorderCapture('g2', 'up', listed)).toBe(false);
		expect(doc.reorderCapture('g1', 'up', listed)).toBe(false);
		expect(doc.reorderCapture('g4', 'down', listed)).toBe(false);
		expect(doc.undoCount).toBe(0);

		expect(doc.reorderCapture('g3', 'up', listed)).toBe(true);
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g3', 'g2', 'g1', 'g4']);
		expect(doc.undoCount).toBe(1);

		expect(doc.reorderCapture('g1', 'down', listed)).toBe(true);
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g3', 'g2', 'g4', 'g1']);
		expect(doc.undoCount).toBe(2);

		// Undo restores each previous order step
		doc.undo({ selectedCaptureIds: [], selectedImageIds: [] });
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g3', 'g2', 'g1', 'g4']);

		doc.undo({ selectedCaptureIds: [], selectedImageIds: [] });
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g1', 'g2', 'g3', 'g4']);

		// Redo reapplies reorder
		doc.redo({ selectedCaptureIds: [], selectedImageIds: [] });
		expect(doc.captureGroups.map((g) => g.id)).toEqual(['g3', 'g2', 'g1', 'g4']);
	});

	it('transitions OCR state atomically and ignores missing capture IDs', () => {
		const doc = new CanvasDocumentState();
		const g1 = makeGroup('g1', 0, 0, {
			latex: 'old',
			ocrError: 'boom',
			ocrNote: 'note',
			isRecognizing: false
		});
		doc.addCaptureGroup(g1);

		expect(doc.startCaptureOcr('missing', 'Model')).toBeUndefined();
		expect(doc.setCaptureOcrProgress('missing', { status: 'loading', message: 'Load' })).toBe(
			false
		);
		expect(doc.completeCaptureOcr('missing', { latex: 'x' })).toBe(false);
		expect(doc.failCaptureOcr('missing', 'err')).toBe(false);
		expect(doc.setCaptureModelOverride('missing', null)).toBe(false);

		const started = doc.startCaptureOcr('g1', 'TexTeller');
		expect(started?.isRecognizing).toBe(true);
		expect(started?.ocrError).toBeNull();
		expect(started?.ocrNote).toBeNull();
		expect(started?.modelLabel).toBe('TexTeller');

		expect(doc.setCaptureOcrProgress('g1', { status: 'recognizing', message: 'Recognizing' })).toBe(
			true
		);
		expect(doc.captureGroups[0].ocrProgress?.message).toBe('Recognizing');

		expect(doc.completeCaptureOcr('g1', { latex: 'x^2', note: 'ok' })).toBe(true);
		expect(doc.captureGroups[0]).toMatchObject({
			latex: 'x^2',
			ocrNote: 'ok',
			ocrProgress: null,
			isRecognizing: false
		});

		expect(doc.failCaptureOcr('g1', 'Network failed')).toBe(true);
		expect(doc.captureGroups[0]).toMatchObject({
			ocrError: 'Network failed',
			ocrProgress: null,
			isRecognizing: false
		});

		expect(doc.setCaptureModelOverride('g1', { providerId: 'ollama' })).toBe(true);
		expect(doc.captureGroups[0].modelOverride).toEqual({ providerId: 'ollama' });
	});

	it('previews, commits, and cancels group drag sessions through the shared translation command', () => {
		const doc = new CanvasDocumentState();
		const img = makeImage('img-1', 100, 100);
		const cap = makeGroup('cap-1', 110, 105, { width: 40, height: 20 });
		const stroke = makeStroke('s-1', 115, 110);
		doc.addImage(img);
		doc.addCaptureGroup(cap);
		doc.addStroke(stroke);

		const session = doc.createDragSession({ groups: [cap], images: [img] });
		const versionBefore = doc.baseSceneVersion;

		doc.previewGroupDrag(session, 30, 15);
		expect(session.undoTaken).toBe(true);
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 140, y: 120 });
		expect(doc.images[0].rect).toMatchObject({ x: 100, y: 100 });
		expect(doc.strokes[0]).toBe(stroke);
		expect(doc.baseSceneVersion).toBe(versionBefore);

		doc.cancelGroupDrag(session);
		expect(session.undoTaken).toBe(false);
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 110, y: 105 });
		expect(doc.undoCount).toBe(0);

		const commitSession = doc.createDragSession({ groups: [cap], images: [img] });
		doc.previewGroupDrag(commitSession, 25, -10);
		expect(doc.commitGroupDrag(commitSession)).toBe(true);
		expect(doc.captureGroups[0].rect).toMatchObject({ x: 135, y: 95 });
		expect(doc.images[0].rect).toMatchObject({ x: 125, y: 90 });
		expect(doc.strokes[0].bounds.x).toBe(stroke.bounds.x + 25);
		expect(doc.strokes[0].bounds.y).toBe(stroke.bounds.y - 10);
		expect(doc.baseSceneVersion).toBeGreaterThan(versionBefore);
	});
});
