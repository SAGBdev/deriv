import { describe, expect, it } from 'vitest';
import { cleanLatexOutput } from '#lib/latex/format.ts';
import {
	isKatexLoaded,
	KATEX_MAX_EXPAND,
	KATEX_MAX_SIZE,
	KATEX_RENDER_OPTIONS,
	loadKatex,
	renderKatexResultSync,
	renderKatexSync
} from './katex.ts';

describe('renderKatexSync', () => {
	it('configures bounded maxSize, maxExpand, and trust: false', () => {
		expect(KATEX_RENDER_OPTIONS.errorColor).toBe('var(--md-sys-color-error)');
		expect(KATEX_RENDER_OPTIONS.trust).toBe(false);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBe(KATEX_MAX_SIZE);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBeGreaterThan(0);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBeLessThanOrEqual(20);
		expect(KATEX_RENDER_OPTIONS.maxExpand).toBe(KATEX_MAX_EXPAND);
		expect(KATEX_RENDER_OPTIONS.maxExpand).toBeGreaterThan(0);
	});

	it('returns empty string for empty or whitespace input', () => {
		expect(renderKatexSync('')).toBe('');
		expect(renderKatexSync('   \n  ')).toBe('');
	});

	it('lazily loads KaTeX and supports sync rendering', async () => {
		await loadKatex();
		expect(isKatexLoaded()).toBe(true);
		const syncHtml = renderKatexSync('\\int_0^1 x^2 dx');
		expect(syncHtml).toContain('katex');
	});

	it('clamps oversized \\rule dimensions to maxSize', async () => {
		await loadKatex();
		const rawHtml = renderKatexSync('\\rule{100000em}{100000em}') ?? '';
		const rawWidthEm = Number(rawHtml.match(/width:([0-9.]+)em/)?.[1] ?? 0);
		const rawHeightEm = Number(rawHtml.match(/height:([0-9.]+)em/)?.[1] ?? 0);
		expect(rawWidthEm).toBeGreaterThan(0);
		expect(rawHeightEm).toBeGreaterThan(0);
		expect(rawWidthEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
		expect(rawHeightEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);

		const ocrHtml = renderKatexSync(cleanLatexOutput('$$\\rule{100000em}{100000em}$$')) ?? '';
		const ocrWidthEm = Number(ocrHtml.match(/width:([0-9.]+)em/)?.[1] ?? 0);
		const ocrHeightEm = Number(ocrHtml.match(/height:([0-9.]+)em/)?.[1] ?? 0);
		expect(ocrWidthEm).toBeGreaterThan(0);
		expect(ocrHeightEm).toBeGreaterThan(0);
		expect(ocrWidthEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
		expect(ocrHeightEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
	});

	it('blocks untrusted commands such as \\href and \\htmlClass', async () => {
		await loadKatex();
		const hrefHtml = renderKatexSync('\\href{javascript:alert(1)}{click}') ?? '';
		expect(hrefHtml).not.toContain('<a ');
		expect(hrefHtml).not.toContain('href=');
		expect(hrefHtml).toContain('color:var(--md-sys-color-error)');

		const htmlClassHtml = renderKatexSync('\\htmlClass{evil-class}{x}') ?? '';
		expect(htmlClassHtml).not.toContain('class="evil-class"');
		expect(htmlClassHtml).toContain('color:var(--md-sys-color-error)');
	});

	it('returns structured parse error info from renderKatexResultSync', async () => {
		await loadKatex();

		expect(renderKatexResultSync('')).toEqual({ html: '', error: null });
		expect(renderKatexResultSync('   \n  ')).toEqual({ html: '', error: null });

		const valid = renderKatexResultSync('x^2 + 1');
		expect(valid?.error).toBeNull();
		expect(valid?.html).toContain('katex');

		const invalid = renderKatexResultSync('\\frac{1}{');
		expect(invalid).not.toBeNull();
		expect(invalid?.error).toMatch(/parse error/i);
		expect(invalid?.html).toContain('var(--md-sys-color-error)');
	});
});
