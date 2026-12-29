import { createRawSnippet, flushSync } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { THEME_COLORS } from '#lib/theme.ts';
import { themeStore } from '#lib/theme.svelte.ts';
import RootLayout from './+layout.svelte';

const INTER_FONT_STYLESHEET =
	'https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&display=swap';

const emptyChildren = createRawSnippet(() => ({
	render: () => '<div></div>'
}));

function clearInterLinks() {
	for (const el of document.head.querySelectorAll(`link[href="${INTER_FONT_STYLESHEET}"]`)) {
		el.remove();
	}
}

describe('+layout.svelte Inter font promotion', () => {
	afterEach(() => {
		clearInterLinks();
	});

	it('promotes an existing preload link to stylesheet without duplicating link tags', async () => {
		clearInterLinks();
		const preload = document.createElement('link');
		preload.rel = 'preload';
		preload.as = 'style';
		preload.href = INTER_FONT_STYLESHEET;
		document.head.append(preload);

		const rendered = await render(RootLayout, {
			children: emptyChildren,
			data: {},
			params: {}
		});
		try {
			const links = document.head.querySelectorAll(`link[href="${INTER_FONT_STYLESHEET}"]`);
			expect(links).toHaveLength(1);
			expect(links[0]).toBe(preload);
			expect(preload.rel).toBe('stylesheet');
			expect(preload.hasAttribute('as')).toBe(false);
		} finally {
			await rendered.unmount();
		}
	});

	it('creates a stylesheet link when no preload link is present', async () => {
		clearInterLinks();
		const rendered = await render(RootLayout, {
			children: emptyChildren,
			data: {},
			params: {}
		});
		try {
			const links = document.head.querySelectorAll<HTMLLinkElement>(
				`link[rel="stylesheet"][href="${INTER_FONT_STYLESHEET}"]`
			);
			expect(links).toHaveLength(1);
		} finally {
			await rendered.unmount();
		}
	});
});

describe('+layout.svelte SEO head scope', () => {
	it('renders site-wide Open Graph metadata and leaves route-specific canonical/OG tags to pages', async () => {
		const rendered = await render(RootLayout, {
			children: emptyChildren,
			data: {},
			params: {}
		});
		try {
			expect(
				document.head.querySelector('meta[property="og:site_name"]')?.getAttribute('content')
			).toBe('Deriv');
			expect(
				document.head.querySelector('meta[name="twitter:card"]')?.getAttribute('content')
			).toBe('summary_large_image');
			expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(0);
			expect(document.head.querySelectorAll('meta[property="og:url"]')).toHaveLength(0);
			expect(document.head.querySelectorAll('meta[property="og:title"]')).toHaveLength(0);
			expect(document.head.querySelectorAll('meta[name="twitter:title"]')).toHaveLength(0);
		} finally {
			await rendered.unmount();
		}
	});
});

describe('+layout.svelte theme-color sync', () => {
	afterEach(() => {
		themeStore.reset();
		for (const el of document.head.querySelectorAll('meta[data-test-theme-color]')) {
			el.remove();
		}
	});

	it('updates meta[name="theme-color"] tags when the resolved theme changes', async () => {
		const lightMeta = document.createElement('meta');
		lightMeta.name = 'theme-color';
		lightMeta.media = '(prefers-color-scheme: light)';
		lightMeta.content = THEME_COLORS.light;
		lightMeta.setAttribute('data-test-theme-color', '');

		const darkMeta = document.createElement('meta');
		darkMeta.name = 'theme-color';
		darkMeta.media = '(prefers-color-scheme: dark)';
		darkMeta.content = THEME_COLORS.dark;
		darkMeta.setAttribute('data-test-theme-color', '');

		document.head.append(lightMeta, darkMeta);
		themeStore.themePref = 'light';

		const rendered = await render(RootLayout, {
			children: emptyChildren,
			data: {},
			params: {}
		});
		try {
			expect(lightMeta.content).toBe(THEME_COLORS.light);
			expect(darkMeta.content).toBe(THEME_COLORS.light);

			themeStore.themePref = 'dark';
			flushSync();
			expect(lightMeta.content).toBe(THEME_COLORS.dark);
			expect(darkMeta.content).toBe(THEME_COLORS.dark);
		} finally {
			await rendered.unmount();
		}
	});
});
