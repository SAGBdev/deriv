export const GITHUB_REPO_URL = 'https://github.com/SAGBdev/deriv';

const GITHUB_PAGES_ORIGIN = 'https://sagbdev.github.io';
const CUSTOM_DOMAIN_ORIGIN = 'https://deriv.sagb.dev';

/**
 * Resolves the active public site base URL for canonical links:
 * uses GitHub Pages when built with BASE_PATH=/deriv, and the custom domain
 * once deployed at the root path.
 */
export function getSiteBaseUrl(basePath: string = import.meta.env.BASE_URL): string {
	const normalized = basePath.replace(/\/+$/, '');
	if (normalized && normalized !== '.') {
		const withLeading = normalized.startsWith('/') ? normalized : `/${normalized}`;
		return `${GITHUB_PAGES_ORIGIN}${withLeading}`;
	}
	return CUSTOM_DOMAIN_ORIGIN;
}

export function getCanonicalUrl(
	routePath: '/' | '/simple',
	basePath: string = import.meta.env.BASE_URL
): string {
	const siteBase = getSiteBaseUrl(basePath);
	return routePath === '/' ? `${siteBase}/` : `${siteBase}${routePath}`;
}
