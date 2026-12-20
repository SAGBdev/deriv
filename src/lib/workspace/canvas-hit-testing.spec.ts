import { describe, expect, it } from 'vitest';
import { findCaptureGroupAt, findImageAt, findLinkAt } from './canvas-hit-testing.ts';
import type { CanvasImage, CaptureGroup, CaptureLink } from './types.ts';

function makeGroup(id: string, x: number, y: number, width = 100, height = 60): CaptureGroup {
	return {
		id,
		rect: { x, y, width, height },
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

function makeImage(id: string, x: number, y: number, width = 120, height = 80): CanvasImage {
	return {
		id,
		rect: { x, y, width, height },
		canvas: {} as HTMLCanvasElement
	};
}

describe('canvas-hit-testing', () => {
	it('returns the topmost capture group containing a world point', () => {
		const bottom = makeGroup('g1', 0, 0, 100, 100);
		const top = makeGroup('g2', 50, 50, 100, 100);

		expect(findCaptureGroupAt([bottom, top], 75, 75)?.id).toBe('g2');
		expect(findCaptureGroupAt([bottom, top], 20, 20)?.id).toBe('g1');
		expect(findCaptureGroupAt([bottom, top], 200, 200)).toBeUndefined();
	});

	it('returns the topmost image containing a world point', () => {
		const bottom = makeImage('img1', 10, 10, 100, 80);
		const top = makeImage('img2', 60, 40, 100, 80);

		expect(findImageAt([bottom, top], 70, 50)?.id).toBe('img2');
		expect(findImageAt([bottom, top], 20, 20)?.id).toBe('img1');
		expect(findImageAt([bottom, top], 300, 300)).toBeUndefined();
	});

	it('hit-tests link curves using zoom-scaled threshold and ignores orphaned links', () => {
		const g1 = makeGroup('g1', 0, 0, 100, 60);
		const g2 = makeGroup('g2', 200, 0, 100, 60);
		const captureById = new Map<string, CaptureGroup>([
			[g1.id, g1],
			[g2.id, g2]
		]);
		const links: CaptureLink[] = [
			{ id: 'orphan', fromId: 'g1', toId: 'missing', label: '' },
			{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }
		];

		expect(findLinkAt(links, captureById, { x: 0, y: 0, zoom: 1 }, 150, 30)?.id).toBe('l1');
		expect(findLinkAt(links, captureById, { x: 0, y: 0, zoom: 1 }, 150, 120)).toBeUndefined();
		// Zooming out widens world threshold (10 / 0.25 = 40 world px)
		expect(findLinkAt(links, captureById, { x: 0, y: 0, zoom: 0.25 }, 150, 60)?.id).toBe('l1');
		// Zooming in narrows world threshold (10 / 4 = 2.5 world px) so the same point misses
		expect(findLinkAt(links, captureById, { x: 0, y: 0, zoom: 4 }, 150, 60)).toBeUndefined();
	});
});
