import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanLatexOutput } from '#lib/ocr/latex.ts';
import {
	isKatexLoaded,
	KATEX_MAX_EXPAND,
	KATEX_MAX_SIZE,
	KATEX_RENDER_OPTIONS,
	loadKatex,
	renderKatex,
	renderKatexSync
} from './katex.ts';

describe('renderKatex', () => {
	it('configures bounded maxSize, maxExpand, and trust: false', () => {
		expect(KATEX_RENDER_OPTIONS.trust).toBe(false);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBe(KATEX_MAX_SIZE);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBeGreaterThan(0);
		expect(KATEX_RENDER_OPTIONS.maxSize).toBeLessThanOrEqual(20);
		expect(KATEX_RENDER_OPTIONS.maxExpand).toBe(KATEX_MAX_EXPAND);
		expect(KATEX_RENDER_OPTIONS.maxExpand).toBeGreaterThan(0);
	});

	it('returns empty string for empty or whitespace input', async () => {
		expect(await renderKatex('')).toBe('');
		expect(await renderKatex('   \n  ')).toBe('');
		expect(renderKatexSync('')).toBe('');
		expect(renderKatexSync('   \n  ')).toBe('');
	});

	it('lazily loads KaTeX and renders valid LaTeX to HTML, then supports sync rendering', async () => {
		const html = await renderKatex('\\int_0^1 x^2 dx');
		expect(html).toContain('katex');

		await loadKatex();
		expect(isKatexLoaded()).toBe(true);
		const syncHtml = renderKatexSync('x^2 + 1');
		expect(syncHtml).toContain('katex');
	});

	it('clamps oversized \\rule dimensions to maxSize', async () => {
		const rawHtml = await renderKatex('\\rule{100000em}{100000em}');
		const rawWidthEm = Number(rawHtml.match(/width:([0-9.]+)em/)?.[1] ?? 0);
		const rawHeightEm = Number(rawHtml.match(/height:([0-9.]+)em/)?.[1] ?? 0);
		expect(rawWidthEm).toBeGreaterThan(0);
		expect(rawHeightEm).toBeGreaterThan(0);
		expect(rawWidthEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
		expect(rawHeightEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);

		const ocrHtml = await renderKatex(cleanLatexOutput('$$\\rule{100000em}{100000em}$$'));
		const ocrWidthEm = Number(ocrHtml.match(/width:([0-9.]+)em/)?.[1] ?? 0);
		const ocrHeightEm = Number(ocrHtml.match(/height:([0-9.]+)em/)?.[1] ?? 0);
		expect(ocrWidthEm).toBeGreaterThan(0);
		expect(ocrHeightEm).toBeGreaterThan(0);
		expect(ocrWidthEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
		expect(ocrHeightEm).toBeLessThanOrEqual(KATEX_MAX_SIZE);
	});

	it('blocks untrusted commands such as \\href and \\htmlClass', async () => {
		const hrefHtml = await renderKatex('\\href{javascript:alert(1)}{click}');
		expect(hrefHtml).not.toContain('<a ');
		expect(hrefHtml).not.toContain('href=');
		expect(hrefHtml).toContain('color:#cc0000');

		const htmlClassHtml = await renderKatex('\\htmlClass{evil-class}{x}');
		expect(htmlClassHtml).not.toContain('class="evil-class"');
		expect(htmlClassHtml).toContain('color:#cc0000');
	});
});

describe('KaTeX bundle isolation', () => {
	const root = path.resolve(import.meta.dirname, '../../..');

	it('does not statically import katex runtime in katex helper', () => {
		const staticKatexImport = /^\s*import\s+(?!type\b)[^'"]*from\s+['"]katex['"]/m;
		const targets = ['src/lib/ocr/katex.ts'];

		for (const relPath of targets) {
			const source = readFileSync(path.join(root, relPath), 'utf8');
			expect(source, `${relPath} must not statically import katex`).not.toMatch(staticKatexImport);
		}
	});

	it('does not eagerly import katex.min.css in workspace popovers', () => {
		const eagerCssImport = /^\s*import\s+['"]katex\/dist\/katex\.min\.css['"]/m;
		const targets = [
			'src/lib/components/workspace/CapturePopover.svelte',
			'src/lib/components/workspace/ChainPopover.svelte'
		];

		for (const relPath of targets) {
			const source = readFileSync(path.join(root, relPath), 'utf8');
			expect(source, `${relPath} must not eagerly import katex.min.css`).not.toMatch(
				eagerCssImport
			);
		}
	});
});
