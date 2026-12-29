import { describe, expect, it } from 'vitest';
import { getCanonicalUrl, getSiteBaseUrl } from './site.ts';

describe('site URL helpers', () => {
	it('resolves GitHub Pages origin when built with a subpath base', () => {
		expect(getSiteBaseUrl('/deriv')).toBe('https://sagbdev.github.io/deriv');
		expect(getCanonicalUrl('/', '/deriv')).toBe('https://sagbdev.github.io/deriv/');
		expect(getCanonicalUrl('/simple', '/deriv')).toBe('https://sagbdev.github.io/deriv/simple');
	});

	it('resolves custom domain origin when built at root', () => {
		expect(getSiteBaseUrl('')).toBe('https://deriv.sagb.dev');
		expect(getCanonicalUrl('/', '')).toBe('https://deriv.sagb.dev/');
		expect(getCanonicalUrl('/simple', '')).toBe('https://deriv.sagb.dev/simple');
	});
});
