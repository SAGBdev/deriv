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
	css?: string[];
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

		// Client manifest must keep lazy CSS entries for on-demand loading
		const lazyCssBasenames = lazyModules.flatMap((mod) => {
			const cssList = clientManifest[mod]?.css ?? [];
			expect(cssList.length, `${mod} client manifest CSS`).toBeGreaterThan(0);
			return cssList.map((p) => p.split('/').pop() ?? p);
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
});
