import { describe, expect, it } from 'vitest';
import {
	SHELL_CACHE_PREFIX,
	classifyFetchRequest,
	getShellCacheName,
	isDevLocalModelRequest,
	isObsoleteShellCache,
	isPrecacheableAssetPath,
	normalizeBasePath,
	shouldCacheRuntimeResponse
} from './service-worker-policy.ts';

describe('service-worker-policy', () => {
	it('builds versioned shell cache names and only marks older shell caches as obsolete', () => {
		const current = getShellCacheName('v2');
		expect(current).toBe(`${SHELL_CACHE_PREFIX}v2`);
		expect(isObsoleteShellCache(`${SHELL_CACHE_PREFIX}v1`, current)).toBe(true);
		expect(isObsoleteShellCache(current, current)).toBe(false);
		// Must preserve non-shell caches like @huggingface/transformers ONNX weights
		expect(isObsoleteShellCache('transformers-cache', current)).toBe(false);
		expect(isObsoleteShellCache('custom-cache', current)).toBe(false);
	});

	it('filters out host-only static files from precaching while keeping app assets', () => {
		expect(isPrecacheableAssetPath('/_headers')).toBe(false);
		expect(isPrecacheableAssetPath('/robots.txt')).toBe(false);
		expect(isPrecacheableAssetPath('/og-image.png')).toBe(false);
		expect(isPrecacheableAssetPath('/screenshots/canvas-mode.png')).toBe(false);
		expect(isPrecacheableAssetPath('/deriv/screenshots/simple-mode.png')).toBe(false);
		expect(isPrecacheableAssetPath('/subpath/_headers')).toBe(false);
		expect(isPrecacheableAssetPath('/manifest.webmanifest')).toBe(true);
		expect(isPrecacheableAssetPath('/icons/icon-192.png')).toBe(true);
		expect(isPrecacheableAssetPath('/icons/apple-touch-icon.png')).toBe(true);
		expect(isPrecacheableAssetPath('/_app/immutable/entry/app.js')).toBe(true);
	});

	it('normalizes base paths and detects dev local model fetches', () => {
		expect(normalizeBasePath('')).toBe('');
		expect(normalizeBasePath('/')).toBe('');
		expect(normalizeBasePath('/deriv/')).toBe('/deriv');
		expect(normalizeBasePath('deriv')).toBe('/deriv');

		expect(isDevLocalModelRequest('/models/foo/model.onnx', '')).toBe(true);
		expect(isDevLocalModelRequest('/deriv/models/foo/model.onnx', '/deriv')).toBe(true);
		expect(isDevLocalModelRequest('/_app/immutable/foo.js', '')).toBe(false);
	});

	it('classifies fetch requests into bypass, cache-first, and network-first strategies', () => {
		const origin = 'https://deriv.sagb.dev';
		const precachedPaths = new Set([
			'/',
			'/simple',
			'/_app/immutable/entry/app.js',
			'/manifest.webmanifest'
		]);

		expect(
			classifyFetchRequest({
				method: 'POST',
				url: new URL('https://deriv.sagb.dev/'),
				origin,
				mode: 'cors',
				basePath: '',
				precachedPaths
			})
		).toBe('bypass');

		expect(
			classifyFetchRequest({
				method: 'GET',
				url: new URL('https://huggingface.co/Xenova/texify2/resolve/main/model.onnx'),
				origin,
				mode: 'cors',
				basePath: '',
				precachedPaths
			})
		).toBe('bypass');

		expect(
			classifyFetchRequest({
				method: 'GET',
				url: new URL('https://deriv.sagb.dev/models/Xenova/texify2/model.onnx'),
				origin,
				mode: 'cors',
				basePath: '',
				precachedPaths
			})
		).toBe('bypass');

		expect(
			classifyFetchRequest({
				method: 'GET',
				url: new URL('https://deriv.sagb.dev/'),
				origin,
				mode: 'navigate',
				basePath: '',
				precachedPaths
			})
		).toBe('network-first-navigate');

		expect(
			classifyFetchRequest({
				method: 'GET',
				url: new URL('https://deriv.sagb.dev/_app/immutable/entry/app.js'),
				origin,
				mode: 'cors',
				basePath: '',
				precachedPaths
			})
		).toBe('cache-first');

		expect(
			classifyFetchRequest({
				method: 'GET',
				url: new URL('https://deriv.sagb.dev/uncached-asset.json'),
				origin,
				mode: 'cors',
				basePath: '',
				precachedPaths
			})
		).toBe('network-first-asset');
	});

	it('only caches 200 responses that do not specify Cache-Control: no-store', () => {
		expect(shouldCacheRuntimeResponse({ status: 200, headers: new Headers() })).toBe(true);
		expect(
			shouldCacheRuntimeResponse({
				status: 200,
				headers: new Headers({ 'cache-control': 'public, max-age=3600' })
			})
		).toBe(true);
		expect(
			shouldCacheRuntimeResponse({
				status: 200,
				headers: new Headers({ 'cache-control': 'no-store' })
			})
		).toBe(false);
		expect(shouldCacheRuntimeResponse({ status: 404, headers: new Headers() })).toBe(false);
		expect(shouldCacheRuntimeResponse({ status: 206, headers: new Headers() })).toBe(false);
	});
});
