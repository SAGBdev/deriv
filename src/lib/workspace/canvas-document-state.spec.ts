import { describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/geometry.ts';
import type { Stroke } from '#lib/canvas/types.ts';
import { computeCaptureChains } from './graph.ts';
import { CanvasDocumentState, diffImages, diffStrokes } from './canvas-document-state.svelte.ts';
import type { CanvasImage, CaptureGroup } from './types.ts';

vi.mock('./graph.ts', { spy: true });

function makeStroke(id: string, x: number, y: number): Stroke {
	const points = [
		{ x, y, pressure: 0.5 },
		{ x: x + 20, y: y + 10, pressure: 0.6 }
	];
	return {
		id,
		points,
		bounds: computeBounds(points, 4),
		color: '#171614',
		baseWidth: 4
	};
}

function makeGroup(id: string, x: number, y: number): CaptureGroup {
	return {
		id,
		rect: { x, y, width: 100, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: 'x',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
}

function makeImage(id: string, x: number, y: number, blob?: Blob): CanvasImage {
	return {
		id,
		rect: { x, y, width: 80, height: 40 },
		canvas: {} as HTMLCanvasElement,
		persistedBlob: blob
	};
}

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

	it('defers computeCaptureChains when chains are frozen without mutating state in $derived.by', () => {
		const spy = vi.mocked(computeCaptureChains);
		spy.mockClear();

		const doc = new CanvasDocumentState();
		const g1 = makeGroup('g1', 10, 10);
		const g2 = makeGroup('g2', 200, 10);
		doc.captureGroups = [g1, g2];
		doc.links = [{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }];

		expect(doc.chains).toHaveLength(1);

		doc.freezeChains();
		spy.mockClear();
		for (let i = 1; i <= 5; i++) {
			doc.captureGroups[0].rect = { x: 10 + i * 10, y: 10, width: 100, height: 60 };
			expect(doc.chains).toHaveLength(1);
		}
		expect(spy).not.toHaveBeenCalled();

		doc.unfreezeChains();
		expect(doc.chains).toHaveLength(1);
		expect(spy).toHaveBeenCalledTimes(1);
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
			selectedImageIds: ['i1'],
			selectedLinkId: null
		});
		expect(undoResult).not.toBeNull();
		expect(undoResult!.strokeDiff.removedIds).toEqual(['s2']);
		expect(undoResult!.strokeDiff.changedIds).toEqual([]);
		expect(undoResult!.imageDiff.changedIds).toEqual(['i1']);
		expect(doc.strokeCount).toBe(1);
		expect(doc.undoCount).toBe(0);
		expect(doc.redoCount).toBe(1);

		const redoResult = doc.redo({
			selectedCaptureIds: [],
			selectedImageIds: ['i1'],
			selectedLinkId: null
		});
		expect(redoResult).not.toBeNull();
		expect(redoResult!.strokeDiff.changedIds).toEqual(['s2']);
		expect(redoResult!.imageDiff.changedIds).toEqual(['i1']);
		expect(doc.strokeCount).toBe(2);
		expect(doc.undoCount).toBe(1);
		expect(doc.redoCount).toBe(0);
	});

	it('diffs strokes and images accurately for modified and removed records', () => {
		const s1 = makeStroke('s1', 0, 0);
		const s2 = makeStroke('s2', 10, 10);
		const s1Moved = { ...s1, bounds: { ...s1.bounds, x: 50 } };
		const s3 = makeStroke('s3', 20, 20);
		expect(diffStrokes([s1, s2], [s1Moved, s3])).toEqual({
			changedIds: ['s1', 's3'],
			removedIds: ['s2']
		});

		const blobA = new Blob(['a']);
		const blobB = new Blob(['b']);
		const img1 = makeImage('img1', 0, 0, blobA);
		const img2 = makeImage('img2', 10, 10, blobA);
		const img1Updated = makeImage('img1', 0, 0, blobB);
		expect(diffImages([img1, img2], [img1Updated])).toEqual({
			changedIds: ['img1'],
			removedIds: ['img2']
		});
	});

	it('reconciles persistedBlob across live images and undo/redo history stacks', () => {
		const doc = new CanvasDocumentState();
		const img = makeImage('i1', 0, 0);
		doc.addImage(img);
		doc.pushUndoSnapshot();
		doc.images[0].rect = { x: 50, y: 50, width: 80, height: 40 };

		const blob = new Blob(['compressed']);
		expect(doc.reconcileImagePersistedBlob('i1', blob)).toBe(true);
		expect(doc.images[0].persistedBlob).toBe(blob);

		doc.undo({ selectedCaptureIds: [], selectedImageIds: [], selectedLinkId: null });
		expect(doc.images[0].persistedBlob).toBe(blob);
	});

	it('nudges captures and translates contained strokes with undo support', () => {
		const doc = new CanvasDocumentState();
		const g1 = makeGroup('g1', 100, 100);
		const inside = makeStroke('s1', 110, 110);
		doc.captureGroups = [g1];
		doc.setStrokes([inside]);

		const res = doc.nudgeCapture('g1', 20, -10);
		expect(res.moved).toBe(true);
		expect(res.movedStrokeIds).toEqual(['s1']);
		expect(doc.captureGroups[0].rect.x).toBe(120);
		expect(doc.strokes[0].points[0].x).toBe(130);

		doc.undo({ selectedCaptureIds: [], selectedImageIds: [], selectedLinkId: null });
		expect(doc.captureGroups[0].rect.x).toBe(100);
		expect(doc.strokes[0].points[0].x).toBe(110);
	});
});
