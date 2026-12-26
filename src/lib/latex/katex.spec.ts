import { describe, expect, it } from 'vitest';
import { cleanLatexOutput } from '#lib/latex/format.ts';
import {
	isKatexLoaded,
	KATEX_MAX_EXPAND,
	KATEX_MAX_SIZE,
	KATEX_RENDER_OPTIONS,
	loadKatex,
	renderKatexResultSync
} from './katex.ts';

describe('renderKatexResultSync', () => {
	it('configures bounded maxSize, maxExpand, errorColor, and trust: false', () => {
		expect(KATEX_RENDER_OPTIONS.errorColor).toBe('var(--md-sys-color-error)');
		expect(KATEX_RENDER_OPTIONS.trust).toBe(false);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBe(KATEX_MAX_SIZE);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBeGreaterThan(0);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBeLessThanOrEqual(20);
		expect(KATEX_RENDER_OPTIONS.maxExpand).toBe(KATEX_MAX_EXPAND);
		expect(KATEX_RENDER_OPTIONS.maxExpand).toBeGreaterThan(0);
	});

	it('returns empty result for empty or whitespace input', () => {
		expect(renderKatexResultSync('')).toEqual({ html: '', error: null });
		expect(renderKatexResultSync('   \n  ')).toEqual({ html: '', error: null });
	});

	it('lazily loads KaTeX and supports sync rendering', async () => {
		await loadKatex();
		expect(isKatexLoaded()).toBe(true);
		const syncResult = renderKatexResultSync('\\int_0^1 x^2 dx');
		expect(syncResult?.error).toBeNull();
		expect(syncResult?.html).toContain('katex');
	});

	it('clamps oversized \\rule dimensions to maxSize', async () => {
		await loadKatex();
		const rawHtml = renderKatexResultSync('\\rule{100000em}{100000em}')?.html ?? '';
		const rawWidthEm = Number(rawHtml.match(/width:([0-9.]+)em/)?.[1] ?? 0);
		const rawHeightEm = Number(rawHtml.match(/height:([0-9.]+)em/)?.[1] ?? 0);
		expect(rawWidthEm).toBeGreaterThan(0);
		expect(rawHeightEm).toBeGreaterThan(0);
		expect(rawWidthEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
		expect(rawHeightEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);

		const ocrHtml =
			renderKatexResultSync(cleanLatexOutput('$$\\rule{100000em}{100000em}$$'))?.html ?? '';
		const ocrWidthEm = Number(ocrHtml.match(/width:([0-9.]+)em/)?.[1] ?? 0);
		const ocrHeightEm = Number(ocrHtml.match(/height:([0-9.]+)em/)?.[1] ?? 0);
		expect(ocrWidthEm).toBeGreaterThan(0);
		expect(ocrHeightEm).toBeGreaterThan(0);
		expect(ocrWidthEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
		expect(ocrHeightEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
	});

	it('blocks untrusted commands such as \\href and \\htmlClass', async () => {
		await loadKatex();
		const hrefHtml = renderKatexResultSync('\\href{javascript:alert(1)}{click}')?.html ?? '';
		expect(hrefHtml).not.toContain('<a ');
		expect(hrefHtml).not.toContain('href=');
		expect(hrefHtml).toContain('color:var(--md-sys-color-error)');

		const htmlClassHtml = renderKatexResultSync('\\htmlClass{evil-class}{x}')?.html ?? '';
		expect(htmlClassHtml).not.toContain('class="evil-class"');
		expect(htmlClassHtml).toContain('color:var(--md-sys-color-error)');
	});

	it('returns structured parse error info for invalid LaTeX', async () => {
		await loadKatex();

		const invalid = renderKatexResultSync('\\frac{1}{');
		expect(invalid).not.toBeNull();
		expect(invalid?.error).toMatch(/parse error/i);
		expect(invalid?.html).toContain('var(--md-sys-color-error)');
	});
});
