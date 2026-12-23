import { describe, expect, it } from 'vitest';
import { MATH_OCR_PROMPT } from './latex';

describe('MATH_OCR_PROMPT', () => {
	it('instructs models to use aligned environments and & anchors', () => {
		expect(MATH_OCR_PROMPT).toContain('\\begin{aligned}...\\end{aligned}');
		expect(MATH_OCR_PROMPT).toContain('&=');
	});
});
