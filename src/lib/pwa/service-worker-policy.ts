export const SHELL_CACHE_PREFIX = 'deriv-shell-';

const NON_PRECACHEABLE_STATIC_SUFFIXES = ['/_headers', '/robots.txt', '/og-image.png'];
const NON_PRECACHEABLE_STATIC_SEGMENTS = ['/screenshots/'];

export type FetchStrategy =
	'bypass' | 'cache-first' | 'network-first-navigate' | 'network-first-asset';

export function getShellCacheName(version: string): string {
	return `${SHELL_CACHE_PREFIX}${version}`;
}

export function isObsoleteShellCache(cacheName: string, currentCacheName: string): boolean {
	return cacheName.startsWith(SHELL_CACHE_PREFIX) && cacheName !== currentCacheName;
}

export function isPrecacheableAssetPath(pathname: string): boolean {
	return (
		!NON_PRECACHEABLE_STATIC_SUFFIXES.some((suffix) => pathname.endsWith(suffix)) &&
		!NON_PRECACHEABLE_STATIC_SEGMENTS.some((segment) => pathname.includes(segment))
	);
}

export function normalizeBasePath(basePath: string): string {
	if (!basePath || basePath === '/') return '';
	const withLeading = basePath.startsWith('/') ? basePath : `/${basePath}`;
	return withLeading.endsWith('/') ? withLeading.slice(0, -1) : withLeading;
}

export function isDevLocalModelRequest(pathname: string, basePath: string): boolean {
	const prefix = `${normalizeBasePath(basePath)}/models/`;
	return pathname.startsWith(prefix);
}

export function classifyFetchRequest(input: {
	method: string;
	url: URL;
	origin: string;
	mode: RequestMode;
	basePath: string;
	precachedPaths: ReadonlySet<string>;
}): FetchStrategy {
	if (input.method !== 'GET') return 'bypass';
	if (input.url.origin !== input.origin) return 'bypass';
	if (isDevLocalModelRequest(input.url.pathname, input.basePath)) return 'bypass';
	if (input.mode === 'navigate') return 'network-first-navigate';
	if (input.precachedPaths.has(input.url.pathname)) return 'cache-first';
	return 'network-first-asset';
}

export function shouldCacheRuntimeResponse(
	response: Pick<Response, 'status' | 'headers'>
): boolean {
	if (response.status !== 200) return false;
	const cacheControl = response.headers.get('cache-control');
	return !cacheControl?.toLowerCase().includes('no-store');
}
