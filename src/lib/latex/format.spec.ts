import { describe, expect, it } from 'vitest';
import { cleanLatexOutput, formatAllForLlm, formatForLlm } from './format.ts';

describe('cleanLatexOutput', () => {
	it('strips fenced latex code blocks', () => {
		const raw = '```latex\n\\frac{a}{b}\n```';
		expect(cleanLatexOutput(raw)).toBe('\\frac{a}{b}');
	});

	it('strips plain fenced code blocks and outer $$ delimiters', () => {
		const raw = '```\n$$\nx^2 + y^2 = z^2\n$$\n```';
		expect(cleanLatexOutput(raw)).toBe('x^2 + y^2 = z^2');
	});

	it('strips \\[...\\] and \\(...\\) and inline $...$ delimiters', () => {
		expect(cleanLatexOutput('\\[E = mc^2\\]')).toBe('E = mc^2');
		expect(cleanLatexOutput('\\(\\alpha + \\beta\\)')).toBe('\\alpha + \\beta');
		expect(cleanLatexOutput('$\\sum_{i=1}^n i$')).toBe('\\sum_{i=1}^n i');
	});

	it('preserves plain latex and trims whitespace', () => {
		expect(cleanLatexOutput('   \\nabla \\cdot E = \\frac{\\rho}{\\varepsilon_0}  ')).toBe(
			'\\nabla \\cdot E = \\frac{\\rho}{\\varepsilon_0}'
		);
	});

	it('normalizes unicode math symbols and greek letters to LaTeX commands', () => {
		expect(cleanLatexOutput('αx² − β ≤ ∞')).toBe('\\alpha x^2 - \\beta \\leq \\infty');
		expect(cleanLatexOutput('∫₀¹ x × y')).toBe('\\int_0^1 x \\times y');
		expect(cleanLatexOutput('x¹² + a₁₀')).toBe('x^{12} + a_{10}');
	});

	it('preserves outer delimiters when multiple math expressions appear inline or display', () => {
		expect(cleanLatexOutput('$a = 1$ and $b = 2$')).toBe('$a = 1$ and $b = 2$');
		expect(cleanLatexOutput('$$a$$ and $$b$$')).toBe('$$a$$ and $$b$$');
		expect(cleanLatexOutput('\\[a = 1\\] \\[b = 2\\]')).toBe('\\[a = 1\\] \\[b = 2\\]');
		expect(cleanLatexOutput('\\(a = 1\\) and \\(b = 2\\)')).toBe('\\(a = 1\\) and \\(b = 2\\)');
	});

	it('rewrites align/align*/eqnarray environments to aligned and formats rows', () => {
		expect(cleanLatexOutput('\\begin{align*} x = 1 \\\\ y = 2 \\end{align*}')).toBe(
			'\\begin{aligned}\n  x &= 1 \\\\\n  y &= 2\n\\end{aligned}'
		);
		expect(
			cleanLatexOutput('\\begin{eqnarray} a + b \\approx c \\\\[4pt] d \\leq e \\end{eqnarray}')
		).toBe('\\begin{aligned}\n  a + b &\\approx c \\\\[4pt]\n  d &\\leq e\n\\end{aligned}');
	});

	it('wraps top-level multi-line breaks in aligned and inserts & anchors when missing', () => {
		expect(cleanLatexOutput('y = x + 1 \\\\ y = 2x + 3')).toBe(
			'\\begin{aligned}\n  y &= x + 1 \\\\\n  y &= 2x + 3\n\\end{aligned}'
		);
	});

	it('preserves existing & alignment anchors and only formats line breaks', () => {
		expect(cleanLatexOutput('\\begin{aligned} a + b &= c \\\\ &= d \\end{aligned}')).toBe(
			'\\begin{aligned}\n  a + b &= c \\\\\n  &= d\n\\end{aligned}'
		);
	});

	it('leaves matrices and cases untouched when not multi-line at top level', () => {
		const matrix = '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}';
		expect(cleanLatexOutput(matrix)).toBe(matrix);

		const cases = 'f(x) = \\begin{cases} x^2 & x \\geq 0 \\\\ -x & x < 0 \\end{cases}';
		expect(cleanLatexOutput(cases)).toBe(cases);
	});

	it('does not get tricked by & inside nested environments within aligned', () => {
		const raw =
			'\\begin{aligned} f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & x \\leq 0 \\end{cases} \\\\ g(x) = 2 \\end{aligned}';
		expect(cleanLatexOutput(raw)).toBe(
			'\\begin{aligned}\n  f(x) &= \\begin{cases} 1 & x > 0 \\\\ 0 & x \\leq 0 \\end{cases} \\\\\n  g(x) &= 2\n\\end{aligned}'
		);
	});

	it('normalizes CRLF line endings and ignores trailing \\\\ on a single row', () => {
		expect(cleanLatexOutput('x = 1 \\\\')).toBe('x = 1 \\\\');
		expect(
			cleanLatexOutput('\\begin{aligned}\r\n  x &= 1 \\\\\r\n  y &= 2 \\\\\r\n\\end{aligned}')
		).toBe('\\begin{aligned}\n  x &= 1 \\\\\n  y &= 2\n\\end{aligned}');
	});

	it('aligns nested matrices and extended relations identically to chain alignment', () => {
		const raw =
			'\\begin{pmatrix} a & b \\end{pmatrix} = c \\\\ x > 0 \\Rightarrow x^2 > 0 \\\\ a < b \\\\ F \\propto m';
		expect(cleanLatexOutput(raw)).toBe(
			'\\begin{aligned}\n' +
				'  \\begin{pmatrix} a & b \\end{pmatrix} &= c \\\\\n' +
				'  x &> 0 \\Rightarrow x^2 > 0 \\\\\n' +
				'  a &< b \\\\\n' +
				'  F &\\propto m\n' +
				'\\end{aligned}'
		);
	});
});

describe('formatForLlm', () => {
	it('wraps cleaned latex in display math fences', () => {
		expect(formatForLlm('$$a^2 + b^2 = c^2$$')).toBe('$$\na^2 + b^2 = c^2\n$$');
	});
});

describe('formatAllForLlm', () => {
	it('joins cleaned expressions in order using display math fences and skips empty entries', () => {
		expect(
			formatAllForLlm(['$$a = 1$$', '   ', '$$$$', '```latex\nb = 2\n```', 'y = x + 1 \\\\ y = 2x'])
		).toBe(
			'$$\na = 1\n$$\n\n$$\nb = 2\n$$\n\n$$\n\\begin{aligned}\n  y &= x + 1 \\\\\n  y &= 2x\n\\end{aligned}\n$$'
		);
		expect(formatAllForLlm(['', '  ', '$$$$'])).toBe('');
	});
});
