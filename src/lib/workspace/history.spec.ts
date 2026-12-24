import { describe, expect, it } from 'vitest';
import { createHistorySnapshot, pruneSelectionToSnapshot, pushBoundedSnapshot } from './history.ts';
import { createTestCaptureGroup } from './test-helpers.ts';
import type { HistorySnapshot } from './types.ts';

const makeGroup = (id: string) => createTestCaptureGroup(id, 0, 0, { width: 100, height: 50 });

describe('history helpers', () => {
	it('clones rects so mutations do not leak into snapshots', () => {
		const group = makeGroup('g1');
		const snapshot = createHistorySnapshot({
			strokes: [],
			images: [],
			captureGroups: [group]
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
					captureGroups: [makeGroup(`g${i}`)]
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
			captureGroups: [makeGroup('g1')]
		});
		const pruned = pruneSelectionToSnapshot(snapshot, ['g1', 'missing'], ['img-1']);
		expect(pruned).toEqual({
			selectedCaptureIds: ['g1'],
			selectedImageIds: []
		});
	});
});
