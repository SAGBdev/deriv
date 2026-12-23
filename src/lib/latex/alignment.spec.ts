import { describe, expect, it } from 'vitest';
import {
	hasTopLevelAmpersand,
	insertAlignmentMarker,
	readEnvName,
	splitTopLevelRows
} from './alignment.ts';

describe('readEnvName', () => {
	it('reads braced environment names and rejects malformed inputs', () => {
		expect(readEnvName('\\begin{aligned}', 6)).toEqual({ name: 'aligned', end: 15 });
		expect(readEnvName('\\begin{ cases }', 6)).toEqual({ name: 'cases', end: 15 });
		expect(readEnvName('\\beginaligned', 6)).toBeNull();
		expect(readEnvName('\\begin{aligned', 6)).toBeNull();
	});
});

describe('splitTopLevelRows', () => {
	it('splits on top-level \\\\ while preserving optional spacing and ignoring nested envs/braces', () => {
		const input =
			'\\begin{pmatrix} a \\\\ b \\end{pmatrix} = c \\\\[4pt] {x \\\\ y} = z \\\\ w = 1';
		expect(splitTopLevelRows(input)).toEqual([
			{ content: '\\begin{pmatrix} a \\\\ b \\end{pmatrix} = c ', separator: '\\\\[4pt]' },
			{ content: ' {x \\\\ y} = z ', separator: '\\\\' },
			{ content: ' w = 1', separator: '' }
		]);
	});
});

describe('hasTopLevelAmpersand', () => {
	it('detects only unescaped top-level ampersands', () => {
		expect(hasTopLevelAmpersand('x &= 1')).toBe(true);
		expect(hasTopLevelAmpersand('x \\& y = 1')).toBe(false);
		expect(hasTopLevelAmpersand('{a & b} = c')).toBe(false);
		expect(hasTopLevelAmpersand('\\begin{pmatrix} a & b \\end{pmatrix} = c')).toBe(false);
		expect(hasTopLevelAmpersand('\\begin{cases} 1 & x > 0 \\\\ 0 & x \\leq 0 \\end{cases}')).toBe(
			false
		);
	});
});

describe('insertAlignmentMarker', () => {
	it('handles all previously diverging expressions consistently', () => {
		expect(insertAlignmentMarker('\\begin{pmatrix} a & b \\end{pmatrix} = c')).toBe(
			'\\begin{pmatrix} a & b \\end{pmatrix} &= c'
		);
		expect(insertAlignmentMarker('x > 0 \\Rightarrow x^2 > 0')).toBe('x &> 0 \\Rightarrow x^2 > 0');
		expect(insertAlignmentMarker('a < b')).toBe('a &< b');
		expect(insertAlignmentMarker('F \\propto m')).toBe('F &\\propto m');
	});

	it('inserts alignment marker before top-level relation operators only', () => {
		expect(insertAlignmentMarker('x^2 + 1 = 5')).toBe('x^2 + 1 &= 5');
		expect(insertAlignmentMarker('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}')).toBe(
			'\\sum_{i=1}^{n} i &= \\frac{n(n+1)}{2}'
		);
		expect(insertAlignmentMarker('a \\implies b')).toBe('a &\\implies b');
		expect(insertAlignmentMarker('x &= 3')).toBe('x &= 3');
		expect(insertAlignmentMarker('= 5')).toBe('&= 5');
		expect(insertAlignmentMarker('{\\begin{pmatrix} a \\end{pmatrix} = b}')).toBe(
			'{\\begin{pmatrix} a \\end{pmatrix} = b}'
		);
	});

	it('does not match command prefixes as relations', () => {
		expect(insertAlignmentMarker('\\top')).toBe('\\top');
		expect(insertAlignmentMarker('\\left(x\\right) = 1')).toBe('\\left(x\\right) &= 1');
		expect(insertAlignmentMarker('\\neg p')).toBe('\\neg p');
	});
});
