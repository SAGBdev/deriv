import { describe, expect, it } from 'vitest';
import { buildCopiedCaptureBundle, materializePastedBundle } from './clipboard.ts';
import type { CaptureGroup } from './types.ts';

function makeGroup(id: string, x: number, y: number): CaptureGroup {
	return {
		id,
		rect: { x, y, width: 100, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: `f_${id}(x)`,
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: true,
		zoomed: false,
		copied: false
	};
}

describe('clipboard bundle helpers', () => {
	it('bundles selected captures, intersecting strokes, and internal links then remaps IDs on paste', () => {
		const g1 = makeGroup('g1', 10, 20);
		const g2 = makeGroup('g2', 140, 20);
		const bundle = buildCopiedCaptureBundle({
			images: [],
			selectedImageIds: new Set(),
			captureGroups: [g1, g2],
			selectedCaptureIds: ['g1', 'g2'],
			strokes: [
				{
					id: 's1',
					color: '#000',
					baseWidth: 4,
					bounds: { x: 20, y: 30, width: 10, height: 10 },
					points: [{ x: 20, y: 30, pressure: 0.5 }]
				}
			],
			links: [
				{ id: 'l1', fromId: 'g1', toId: 'g2', label: 'step' },
				{ id: 'l-outside', fromId: 'g1', toId: 'g99', label: '' }
			]
		});

		expect(bundle).not.toBeNull();
		expect(bundle!.links).toHaveLength(1);
		expect(bundle!.bounds).toEqual({ x: 10, y: 20, width: 230, height: 60 });

		let seq = 0;
		const pasted = materializePastedBundle(
			bundle!,
			{ x: 110, y: 120, width: 230, height: 60 },
			() => `new-${++seq}`
		);

		expect(pasted.captureGroups[0].rect.x).toBe(110);
		expect(pasted.captureGroups[0].rect.y).toBe(120);
		expect(pasted.captureGroups[0].open).toBe(false);
		expect(pasted.strokes[0].bounds.x).toBe(120);
		expect(pasted.links).toEqual([
			{
				id: pasted.links[0].id,
				fromId: pasted.captureGroups[0].id,
				toId: pasted.captureGroups[1].id,
				label: 'step'
			}
		]);
	});

	it('returns null when nothing is selected', () => {
		const bundle = buildCopiedCaptureBundle({
			images: [],
			selectedImageIds: new Set(),
			captureGroups: [makeGroup('g1', 0, 0)],
			selectedCaptureIds: [],
			strokes: [],
			links: []
		});
		expect(bundle).toBeNull();
	});
});
