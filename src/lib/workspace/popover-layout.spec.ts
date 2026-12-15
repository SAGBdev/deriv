import { describe, expect, it } from 'vitest';
import { computePopoverLayout, renderKatex } from './popover-layout.ts';

describe('computePopoverLayout', () => {
	const camera = { x: 0, y: 0, zoom: 1 };

	it('returns inline layout when capture fits inside stage and meets minimum size', () => {
		const layout = computePopoverLayout(
			{ x: 100, y: 100, width: 300, height: 180 },
			camera,
			1200,
			800
		);
		expect(layout).toEqual({
			inline: true,
			left: 104,
			top: 104,
			width: 292,
			height: 172
		});
	});

	it('returns floating layout clamped to stage margins when capture is too small or near edge', () => {
		const small = computePopoverLayout({ x: 40, y: 40, width: 120, height: 80 }, camera, 1200, 800);
		expect(small.inline).toBe(false);
		expect(small.width).toBeNull();
		expect(small.height).toBeNull();
		expect(small.left).toBe(174);
		expect(small.top).toBe(40);

		const nearRight = computePopoverLayout(
			{ x: 1050, y: 700, width: 100, height: 80 },
			camera,
			1200,
			800
		);
		expect(nearRight.inline).toBe(false);
		expect(nearRight.left).toBeLessThanOrEqual(1200 - 380 - 16);
		expect(nearRight.top).toBeLessThanOrEqual(800 - 320 - 16);
	});
});

describe('renderKatex', () => {
	it('returns empty string for empty or whitespace input', () => {
		expect(renderKatex('')).toBe('');
		expect(renderKatex('   \n  ')).toBe('');
	});

	it('renders valid LaTeX to KaTeX HTML', () => {
		const html = renderKatex('\\int_0^1 x^2 dx');
		expect(html).toContain('katex');
	});
});
