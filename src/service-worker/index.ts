import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { asset, resolve } from '$app/paths';
import { self } from '$app/service-worker';
import {
	classifyFetchRequest,
	getShellCacheName,
	isObsoleteShellCache,
	isPrecacheableAssetPath,
	shouldCacheRuntimeResponse
} from '#lib/pwa/service-worker-policy.ts';

const CACHE_NAME = getShellCacheName(version);
const APP_SHELL_FALLBACK = resolve('/');

const PRECACHE_PATHS = Array.from(
	new Set([
		...immutable.map((entry) => resolve(entry.path)),
		...assets.map((entry) => asset(entry.path)).filter(isPrecacheableAssetPath),
		...prerendered.map((entry) => resolve(entry.path))
	])
);

const PRECACHE_SET = new Set(PRECACHE_PATHS);

self.addEventListener('install', (event) => {
	async function precacheAppShell(): Promise<void> {
		const cache = await caches.open(CACHE_NAME);
		await cache.addAll(PRECACHE_PATHS);
	}

	// Do not call self.skipWaiting() here so an active scratchpad session
	// is never interrupted mid-stroke; the new worker activates cleanly
	// once all tabs/windows of the previous version close.
	event.waitUntil(precacheAppShell());
});

self.addEventListener('activate', (event) => {
	async function pruneObsoleteShellCaches(): Promise<void> {
		const keys = await caches.keys();
		await Promise.all(
			keys.filter((key) => isObsoleteShellCache(key, CACHE_NAME)).map((key) => caches.delete(key))
		);
	}

	event.waitUntil(pruneObsoleteShellCaches());
});

self.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	const strategy = classifyFetchRequest({
		method: event.request.method,
		url,
		origin: self.location.origin,
		mode: event.request.mode,
		basePath: APP_SHELL_FALLBACK,
		precachedPaths: PRECACHE_SET
	});

	if (strategy === 'bypass') return;

	async function respond(): Promise<Response> {
		const cache = await caches.open(CACHE_NAME);

		if (strategy === 'cache-first') {
			const cached = await cache.match(url.pathname);
			if (cached) return cached;
		}

		try {
			const response = await fetch(event.request);
			if (shouldCacheRuntimeResponse(response)) {
				void cache.put(event.request, response.clone()).catch(() => {});
			}
			return response;
		} catch (error) {
			const exact = await cache.match(event.request);
			if (exact) return exact;

			const byPath = await cache.match(url.pathname);
			if (byPath) return byPath;

			if (strategy === 'network-first-navigate') {
				const fallback = await cache.match(APP_SHELL_FALLBACK);
				if (fallback) return fallback;
			}

			throw error;
		}
	}

	event.respondWith(respond());
});
