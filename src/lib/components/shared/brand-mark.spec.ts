import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = resolve(import.meta.dirname, '../../../..');
const BRAND_MARK_PATH = resolve(ROOT_DIR, 'src/lib/components/shared/BrandMark.svelte');
const LOGO_SVG_PATH = resolve(ROOT_DIR, 'src/lib/assets/logo.svg');

function extractSvgGeometry(source: string) {
	const viewBox = source.match(/viewBox="([^"]+)"/)?.[1] ?? '';
	const paths = Array.from(source.matchAll(/\bd="([^"]+)"/g), (m) => m[1]);
	const circles = Array.from(
		source.matchAll(/<circle\b[^>]*>/g),
		(m) =>
			`${m[0].match(/\bcx="([^"]+)"/)?.[1]},${m[0].match(/\bcy="([^"]+)"/)?.[1]},${m[0].match(/\br="([^"]+)"/)?.[1]}`
	);
	const rects = Array.from(
		source.matchAll(/<rect\b[^>]*>/g),
		(m) =>
			`${m[0].match(/\bx="([^"]+)"/)?.[1]},${m[0].match(/\by="([^"]+)"/)?.[1]},${m[0].match(/\bwidth="([^"]+)"/)?.[1]},${m[0].match(/\bheight="([^"]+)"/)?.[1]}`
	);
	return { viewBox, paths, circles, rects };
}

describe('BrandMark parity with logo.svg', () => {
	it('keeps BrandMark.svelte vector geometry identical to src/lib/assets/logo.svg', () => {
		const brandMark = extractSvgGeometry(readFileSync(BRAND_MARK_PATH, 'utf-8'));
		const logoSvg = extractSvgGeometry(readFileSync(LOGO_SVG_PATH, 'utf-8'));

		expect(brandMark.viewBox).toBe('0 0 170 64');
		expect(brandMark.paths.length).toBeGreaterThan(0);
		expect(brandMark).toEqual(logoSvg);
	});
});
