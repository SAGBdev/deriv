import { describe, expect, it } from 'vitest';
import {
	composeChainLatex,
	composeChainOutput,
	computeCaptureChains,
	computeLinkCurve,
	distanceToLinkCurve,
	escapeLatexText,
	insertAlignmentMarker,
	isPointWithinCurveBounds,
	wouldCreateCycle
} from './graph.ts';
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

describe('chain LaTeX and Markdown composition', () => {
	it('inserts alignment marker before top-level relation operators only', () => {
		expect(insertAlignmentMarker('x^2 + 1 = 5')).toBe('x^2 + 1 &= 5');
		expect(insertAlignmentMarker('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}')).toBe(
			'\\sum_{i=1}^{n} i &= \\frac{n(n+1)}{2}'
		);
		expect(insertAlignmentMarker('a \\implies b')).toBe('a &\\implies b');
		expect(insertAlignmentMarker('x &= 3')).toBe('x &= 3');
	});

	it('escapes special LaTeX characters in comments', () => {
		expect(escapeLatexText('50% of $x_1$ & {a}')).toBe('50\\% of \\$x\\_1\\$ \\& \\{a\\}');
	});

	it('composes aligned and gather blocks with comments', () => {
		const nodes = [
			{ latex: '2x + 4 = 10', comment: 'given' },
			{ latex: '2x = 6', comment: 'subtract 4' },
			{ latex: 'x = 3' }
		];

		const aligned = composeChainLatex(nodes, 'aligned');
		expect(aligned).toBe(
			'\\begin{aligned}\n' +
				'2x + 4 &= 10 && \\quad \\text{(given)} \\\\\n' +
				'2x &= 6 && \\quad \\text{(subtract 4)} \\\\\n' +
				'x &= 3\n' +
				'\\end{aligned}'
		);

		const gather = composeChainLatex(nodes, 'gather');
		expect(gather).toContain('\\begin{gather}');
		expect(gather).toContain('2x + 4 = 10 \\quad \\text{(given)}');
		expect(gather).toContain('\\end{gather}');
	});

	it('composes markdown output with comments and display math', () => {
		const output = composeChainOutput(
			[{ latex: 'f(x) = x^2', comment: 'Start with quadratic' }, { latex: "f'(x) = 2x" }],
			'markdown'
		);
		expect(output).toContain('Start with quadratic');
		expect(output).toContain('$$\nf(x) = x^2\n$$');
		expect(output).toContain("$$\nf'(x) = 2x\n$$");
	});
});

describe('link curve geometry', () => {
	it('computes edge-anchored curves and accurate hit distances', () => {
		const from = { x: 0, y: 0, width: 100, height: 60 };
		const to = { x: 240, y: 0, width: 100, height: 60 };
		const curve = computeLinkCurve(from, to, 4);

		expect(curve.start.x).toBeGreaterThanOrEqual(100);
		expect(curve.end.x).toBeLessThanOrEqual(240);
		expect(distanceToLinkCurve(curve.start.x, curve.start.y, curve)).toBeLessThan(0.5);
		expect(distanceToLinkCurve(170, 500, curve)).toBeGreaterThan(400);
	});

	it('returns exact Euclidean distance on degenerate near-zero link curves', () => {
		const degenerate = {
			start: { x: 10, y: 20 },
			control: { x: 10, y: 20 },
			end: { x: 10 + 1e-6, y: 20 }
		};
		expect(distanceToLinkCurve(13, 24, degenerate)).toBeCloseTo(5, 5);
		expect(distanceToLinkCurve(13, 24, { ...degenerate, end: { x: 10, y: 20 } })).toBeCloseTo(5, 6);
	});

	it('prunes distant points via isPointWithinCurveBounds without missing bowed curve hits', () => {
		const from = { x: 0, y: 0, width: 100, height: 60 };
		const to = { x: 240, y: 0, width: 100, height: 60 };
		const curve = computeLinkCurve(from, to, 4);

		// Control point bows outward; point at control must be inside bounds
		expect(isPointWithinCurveBounds(curve.control.x, curve.control.y, curve, 10)).toBe(true);
		// Midpoint of curve is inside bounds
		expect(isPointWithinCurveBounds(curve.start.x, curve.start.y, curve, 10)).toBe(true);
		// Distant point is pruned
		expect(isPointWithinCurveBounds(170, 500, curve, 10)).toBe(false);
	});
});
