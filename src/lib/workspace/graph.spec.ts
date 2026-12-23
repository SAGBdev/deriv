import { describe, expect, it } from 'vitest';
import { computeCaptureChains, wouldCreateCycle } from './graph.ts';
import type { CaptureGroup, CaptureLink } from './types.ts';

function makeCapture(id: string, x: number, y: number, latex = '', comment = ''): CaptureGroup {
	return {
		id,
		rect: { x, y, width: 120, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex,
		comment,
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
}

function makeLink(id: string, fromId: string, toId: string, label = ''): CaptureLink {
	return { id, fromId, toId, label };
}

describe('capture graph logic', () => {
	it('detects direct and transitive cycles', () => {
		const links = [makeLink('l1', 'a', 'b'), makeLink('l2', 'b', 'c')];

		expect(wouldCreateCycle(links, 'a', 'a')).toBe(true);
		expect(wouldCreateCycle(links, 'c', 'a')).toBe(true);
		expect(wouldCreateCycle(links, 'b', 'a')).toBe(true);
		expect(wouldCreateCycle(links, 'a', 'c')).toBe(false);
		expect(wouldCreateCycle(links, 'c', 'd')).toBe(false);
	});

	it('orders a linear chain topologically regardless of spatial coordinates', () => {
		const captures = [
			makeCapture('a', 300, 300, 'x = 1'),
			makeCapture('b', 100, 100, 'x + 1 = 2'),
			makeCapture('c', 50, 50, '2 = 2')
		];
		const links = [makeLink('l1', 'a', 'b'), makeLink('l2', 'b', 'c')];

		const chains = computeCaptureChains(captures, links);
		expect(chains).toHaveLength(1);
		expect(chains[0].orderedIds).toEqual(['a', 'b', 'c']);
		expect(chains[0].id).toBe('a');
		expect(chains[0].terminalId).toBe('c');
		expect(chains[0].nodeIndexById.get('a')).toBe(1);
		expect(chains[0].nodeIndexById.get('b')).toBe(2);
		expect(chains[0].nodeIndexById.get('c')).toBe(3);
	});

	it('splits disconnected graphs into separate chains and ignores unlinked captures', () => {
		const captures = [
			makeCapture('a', 0, 0),
			makeCapture('b', 0, 100),
			makeCapture('solo', 500, 500),
			makeCapture('c', 200, 200),
			makeCapture('d', 200, 320)
		];
		const links = [makeLink('l1', 'a', 'b'), makeLink('l2', 'c', 'd')];

		const chains = computeCaptureChains(captures, links);
		expect(chains).toHaveLength(2);
		expect(chains[0].orderedIds).toEqual(['a', 'b']);
		expect(chains[1].orderedIds).toEqual(['c', 'd']);
	});

	it('breaks topological ties spatially (top-to-bottom, left-to-right)', () => {
		const captures = [
			makeCapture('root', 100, 0),
			makeCapture('right', 240, 120),
			makeCapture('left', 20, 120)
		];
		const links = [makeLink('l1', 'root', 'right'), makeLink('l2', 'root', 'left')];

		const chains = computeCaptureChains(captures, links);
		expect(chains).toHaveLength(1);
		expect(chains[0].orderedIds).toEqual(['root', 'left', 'right']);
	});
});
