import { describe, expect, it } from 'vitest';
import { createHistorySnapshot, pruneSelectionToSnapshot, pushBoundedSnapshot } from './history.ts';
import type { CaptureGroup, HistorySnapshot } from './types.ts';

function makeGroup(id: string): CaptureGroup {
	return {
		id,
		rect: { x: 0, y: 0, width: 100, height: 50 },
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

describe('history helpers', () => {
	it('clones rects and links so mutations do not leak into snapshots', () => {
		const group = makeGroup('g1');
		const snapshot = createHistorySnapshot({
			strokes: [],
			images: [],
			captureGroups: [group],
			links: [{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }]
		});
		group.rect.x = 999;
		expect(snapshot.captureGroups[0].rect.x).toBe(0);
	});

	it('bounds stack growth to the configured limit', () => {
		const stack: HistorySnapshot[] = [];
		for (let i = 0; i < 5; i++) {
			pushBoundedSnapshot(
				stack,
				createHistorySnapshot({
					strokes: [],
					images: [],
					captureGroups: [makeGroup(`g${i}`)],
					links: []
				}),
				3
			);
		}
		expect(stack.map((s) => s.captureGroups[0].id)).toEqual(['g2', 'g3', 'g4']);
	});

	it('prunes selections referencing removed entities', () => {
		const snapshot = createHistorySnapshot({
			strokes: [],
			images: [],
			captureGroups: [makeGroup('g1')],
			links: [{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }]
		});
		const pruned = pruneSelectionToSnapshot(snapshot, ['g1', 'missing'], ['img-1'], 'l-missing');
		expect(pruned).toEqual({
			selectedCaptureIds: ['g1'],
			selectedImageIds: [],
			selectedLinkId: null
		});
	});
});
