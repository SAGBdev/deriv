import { describe, expect, it } from 'vitest';
import { composeChainLatex, composeChainOutput, escapeLatexText } from './chain-format.ts';

describe('chain LaTeX and Markdown composition', () => {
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

	it('composes aligned blocks consistently for nested matrices and extended relations', () => {
		const aligned = composeChainLatex(
			[
				{ latex: '\\begin{pmatrix} a & b \\end{pmatrix} = c' },
				{ latex: 'x > 0 \\Rightarrow x^2 > 0' },
				{ latex: 'a < b' },
				{ latex: 'F \\propto m' }
			],
			'aligned'
		);

		expect(aligned).toBe(
			'\\begin{aligned}\n' +
				'\\begin{pmatrix} a & b \\end{pmatrix} &= c \\\\\n' +
				'x &> 0 \\Rightarrow x^2 > 0 \\\\\n' +
				'a &< b \\\\\n' +
				'F &\\propto m\n' +
				'\\end{aligned}'
		);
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
