import { describe, expect, it } from 'vitest';
import { cleanLatexOutput, formatForLlm } from './latex';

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
});

describe('formatForLlm', () => {
	it('wraps cleaned latex in display math fences', () => {
		expect(formatForLlm('$$a^2 + b^2 = c^2$$')).toBe('$$\na^2 + b^2 = c^2\n$$');
	});
});
