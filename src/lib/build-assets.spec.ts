import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '..', '..');
const INDEX_HTML_PATH = resolve(ROOT_DIR, 'build/index.html');
const SIMPLE_HTML_PATH = resolve(ROOT_DIR, 'build/simple.html');
const CLIENT_MANIFEST_PATH = resolve(ROOT_DIR, '.svelte-kit/output/client/.vite/manifest.json');
const SERVER_MANIFEST_PATH = resolve(ROOT_DIR, '.svelte-kit/output/server/.vite/manifest.json');

const HAS_BUILD_OUTPUT =
	existsSync(INDEX_HTML_PATH) &&
	existsSync(SIMPLE_HTML_PATH) &&
	existsSync(CLIENT_MANIFEST_PATH) &&
	existsSync(SERVER_MANIFEST_PATH);

interface ManifestEntry {
	file?: string;
	css?: string[];
	assets?: string[];
	dynamicImports?: string[];
}

type ViteManifest = Record<string, ManifestEntry>;

function readActiveStylesheetHrefs(html: string): string[] {
	const links = Array.from(html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g), (m) => m[0]);
	return links
		.filter((tag) => !/\bdisabled\b/.test(tag))
		.map((tag) => tag.match(/href="([^"]+)"/)?.[1] ?? '')
		.filter(Boolean);
}

function readModulePreloadHrefs(html: string): string[] {
	const links = Array.from(html.matchAll(/<link[^>]+rel="modulepreload"[^>]*>/g), (m) => m[0]);
	return links.map((tag) => tag.match(/href="([^"]+)"/)?.[1] ?? '').filter(Boolean);
}

function basenameOf(assetPath: string): string {
	return assetPath.split('/').pop() ?? assetPath;
}

describe.skipIf(!HAS_BUILD_OUTPUT)('prerendered build asset hygiene', () => {
	it('omits lazy-only component stylesheets from prerendered HTML while retaining them in the client manifest', () => {
		const clientManifest = JSON.parse(readFileSync(CLIENT_MANIFEST_PATH, 'utf-8')) as ViteManifest;
		const serverManifest = JSON.parse(readFileSync(SERVER_MANIFEST_PATH, 'utf-8')) as ViteManifest;

		const lazyModules = [
			'src/lib/components/ui/ConfirmDialog.svelte',
			'src/lib/components/ocr/OcrSettingsPanel.svelte',
			'src/lib/components/workspace/CapturePopover.svelte',
			'src/lib/components/simple/SimpleCropModal.svelte'
		];

		// Server manifest page entries must not reference client-only lazy modules
		expect(serverManifest['src/routes/+page.svelte']?.dynamicImports ?? []).toEqual([]);
		expect(serverManifest['src/routes/simple/+page.svelte']?.dynamicImports ?? []).toEqual([]);
		expect(
			serverManifest['src/lib/components/simple/SimpleFeed.svelte']?.dynamicImports ?? []
		).toEqual([]);

		// Client manifest must keep lazy CSS entries for on-demand loading
		const lazyCssBasenames = lazyModules.flatMap((mod) => {
			const cssList = clientManifest[mod]?.css ?? [];
			expect(cssList.length, `${mod} client manifest CSS`).toBeGreaterThan(0);
			return cssList.map(basenameOf);
		});

		const indexHrefs = readActiveStylesheetHrefs(readFileSync(INDEX_HTML_PATH, 'utf-8'));
		const simpleHrefs = readActiveStylesheetHrefs(readFileSync(SIMPLE_HTML_PATH, 'utf-8'));

		for (const file of lazyCssBasenames) {
			expect(
				indexHrefs.some((href) => href.includes(file)),
				`build/index.html must not eagerly load ${file}`
			).toBe(false);
			expect(
				simpleHrefs.some((href) => href.includes(file)),
				`build/simple.html must not eagerly load ${file}`
			).toBe(false);
		}
	});

	it('omits post-capture turn card, math preview, modal, and image modules from build/simple.html', () => {
		const clientManifest = JSON.parse(readFileSync(CLIENT_MANIFEST_PATH, 'utf-8')) as ViteManifest;
		const simpleHtml = readFileSync(SIMPLE_HTML_PATH, 'utf-8');
		const simpleStyles = readActiveStylesheetHrefs(simpleHtml);
		const simplePreloads = readModulePreloadHrefs(simpleHtml);

		const simpleLazyEntries = [
			{ key: 'src/lib/components/simple/SimpleTurnCard.svelte', expectCss: true },
			{ key: 'src/lib/components/ui/ModalDialog.svelte', expectCss: true },
			{ key: 'src/lib/simple/image.ts', expectCss: false }
		];

		for (const { key, expectCss } of simpleLazyEntries) {
			const entry = clientManifest[key];
			expect(entry, `${key} client manifest entry`).toBeDefined();
			const chunkPath = entry?.file;
			expect(chunkPath, `${key} client manifest chunk`).toBeTruthy();

			const chunkFile = basenameOf(chunkPath ?? '');
			expect(
				simplePreloads.some((href) => href.includes(chunkFile)),
				`build/simple.html must not modulepreload ${key} (${chunkFile})`
			).toBe(false);

			const cssList = entry?.css ?? [];
			if (expectCss) {
				expect(cssList.length, `${key} client manifest CSS`).toBeGreaterThan(0);
			}
			for (const cssPath of cssList) {
				const cssFile = basenameOf(cssPath);
				expect(
					simpleStyles.some((href) => href.includes(cssFile)),
					`build/simple.html must not eagerly load ${cssFile}`
				).toBe(false);
			}
		}

		// MathPreview.svelte may be emitted as a shared chunk keyed by hash rather than source path.
		const mathPreviewEntries = Object.values(clientManifest).filter((entry) =>
			entry.css?.some((cssPath) => cssPath.includes('/MathPreview.'))
		);
		expect(mathPreviewEntries.length, 'MathPreview client manifest entries').toBeGreaterThan(0);
		for (const entry of mathPreviewEntries) {
			if (entry.file) {
				const chunkFile = basenameOf(entry.file);
				expect(
					simplePreloads.some((href) => href.includes(chunkFile)),
					`build/simple.html must not modulepreload MathPreview chunk (${chunkFile})`
				).toBe(false);
			}
			for (const cssPath of entry.css ?? []) {
				if (!cssPath.includes('/MathPreview.')) continue;
				const cssFile = basenameOf(cssPath);
				expect(
					simpleStyles.some((href) => href.includes(cssFile)),
					`build/simple.html must not eagerly load ${cssFile}`
				).toBe(false);
			}
		}
	});

	it('self-hosts Inter without Google Fonts requests and includes static OG/Twitter fallback metadata', () => {
		const clientManifest = JSON.parse(readFileSync(CLIENT_MANIFEST_PATH, 'utf-8')) as ViteManifest;
		const bundledInterFonts = Object.values(clientManifest).flatMap((entry) =>
			(entry.assets ?? []).filter((asset) => /inter-.*-opsz-normal.*\.woff2$/i.test(asset))
		);
		expect(bundledInterFonts.length, 'bundled self-hosted Inter woff2 assets').toBeGreaterThan(0);

		for (const path of [INDEX_HTML_PATH, SIMPLE_HTML_PATH]) {
			const html = readFileSync(path, 'utf-8');
			expect(html, `${path} omits fonts.googleapis.com`).not.toContain('fonts.googleapis.com');
			expect(html, `${path} omits fonts.gstatic.com`).not.toContain('fonts.gstatic.com');
			expect(html, `${path} includes static og:title`).toContain('property="og:title"');
			expect(html, `${path} includes static og:image`).toContain('property="og:image"');
			expect(html, `${path} includes static twitter:card`).toContain('name="twitter:card"');
		}
	});
});
