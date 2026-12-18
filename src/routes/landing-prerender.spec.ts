import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../..');
const BUILD_DIR = resolve(ROOT_DIR, 'build');

function stripNoscript(html: string): string {
	return html.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');
}

function getStylesheetLinks(html: string): string[] {
	return [...html.matchAll(/<link\b[^>]*>/gi)]
		.map((match) => match[0])
		.filter((tag) => /\brel=["']stylesheet["']/i.test(tag));
}

describe('landing page prerendered build output', () => {
	let indexHtml = '';
	let appHtml = '';
	let simpleHtml = '';

	beforeAll(() => {
		const indexPath = resolve(BUILD_DIR, 'index.html');
		if (!existsSync(indexPath)) {
			execFileSync('pnpm', ['build'], {
				cwd: ROOT_DIR,
				stdio: 'pipe'
			});
		}
		indexHtml = readFileSync(indexPath, 'utf-8');
		appHtml = readFileSync(resolve(BUILD_DIR, 'app.html'), 'utf-8');
		simpleHtml = readFileSync(resolve(BUILD_DIR, 'simple.html'), 'utf-8');
	}, 60_000);

	it('keeps route SSR configuration and deferred CSS imports intact in source files', () => {
		const layoutTs = readFileSync(resolve(ROOT_DIR, 'src/routes/+layout.ts'), 'utf-8');
		expect(layoutTs).toMatch(/export\s+const\s+prerender\s*=\s*true/);
		expect(layoutTs).not.toMatch(/export\s+const\s+ssr\s*=\s*false/);

		for (const routeFile of ['src/routes/app/+page.ts', 'src/routes/simple/+page.ts']) {
			const source = readFileSync(resolve(ROOT_DIR, routeFile), 'utf-8');
			expect(source, `${routeFile} must export ssr = false`).toMatch(
				/export\s+const\s+ssr\s*=\s*false/
			);
		}

		const appTemplate = readFileSync(resolve(ROOT_DIR, 'src/app.html'), 'utf-8');
		for (const link of getStylesheetLinks(stripNoscript(appTemplate))) {
			expect(link).not.toMatch(/fonts\.googleapis\.com/i);
		}

		const staticKatexCss = /^\s*import\s+['"]katex\/dist\/katex\.min\.css['"]/m;
		for (const component of [
			'src/lib/components/landing/CanvasDemo.svelte',
			'src/lib/components/landing/ChainPreview.svelte'
		]) {
			const source = readFileSync(resolve(ROOT_DIR, component), 'utf-8');
			expect(source, `${component} must not statically import katex.min.css`).not.toMatch(
				staticKatexCss
			);
		}
	});

	it('prerenders hero markup, CTAs, title, and OpenGraph metadata in build/index.html', () => {
		expect(indexHtml).toMatch(/<title>Deriv — Infinite Math Scratchpad<\/title>/);
		expect(indexHtml).toMatch(/<meta\s+property="og:title"/);
		expect(indexHtml).toMatch(/<meta\s+property="og:description"/);
		expect(indexHtml).toMatch(/<meta\s+property="og:image"/);
		expect(indexHtml).toMatch(
			/<h1\b[^>]*id="landing-title"[^>]*>Write math freely\. Instant LaTeX in place\.<\/h1>/
		);
		expect(indexHtml).toMatch(/<a\b[^>]*href="\.\/app"[^>]*>/);
		expect(indexHtml).toMatch(/<a\b[^>]*href="\.\/simple"[^>]*>/);
	});

	it('omits data-theme on .site-shell during SSR when themePreference is system', () => {
		const shellTag = indexHtml.match(/<div\b[^>]*class="[^"]*\bsite-shell\b[^"]*"[^>]*>/);
		expect(shellTag).not.toBeNull();
		expect(shellTag?.[0]).not.toMatch(/\bdata-theme=/);
	});

	it('excludes render-blocking Google Fonts and KaTeX stylesheet links while keeping a CSP-safe noscript fallback', () => {
		const activeHtml = stripNoscript(indexHtml);
		const stylesheetLinks = getStylesheetLinks(activeHtml);

		expect(stylesheetLinks.length).toBeGreaterThan(0);
		for (const link of stylesheetLinks) {
			expect(link).not.toMatch(/fonts\.googleapis\.com/i);
			expect(link).not.toMatch(/katex[^"']*\.css/i);
		}

		expect(indexHtml).toMatch(
			/<noscript>\s*<link\b[^>]*rel="stylesheet"[^>]*href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter/i
		);
		expect(indexHtml).not.toMatch(/\bonload=/i);
	});

	it('keeps /app and /simple as CSR shells without blocking Google Fonts links', () => {
		for (const [route, html] of [
			['/app', appHtml],
			['/simple', simpleHtml]
		] as const) {
			expect(html, `${route} should remain a CSR shell`).not.toMatch(/<h1\b/i);
			const stylesheetLinks = getStylesheetLinks(stripNoscript(html));
			for (const link of stylesheetLinks) {
				expect(link, `${route} should not include blocking Google Fonts CSS`).not.toMatch(
					/fonts\.googleapis\.com/i
				);
			}
		}
	});
});
