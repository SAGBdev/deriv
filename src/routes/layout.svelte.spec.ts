import { createRawSnippet, flushSync } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { THEME_COLORS } from '#lib/theme.ts';
import { themeStore } from '#lib/theme.svelte.ts';
import RootLayout from './+layout.svelte';

const emptyChildren = createRawSnippet(() => ({
	render: () => '<div></div>'
}));

describe('+layout.svelte head hygiene', () => {
	it('does not inject external Google Fonts stylesheets or duplicate route-specific canonical tags', async () => {
		const rendered = await render(RootLayout, {
			children: emptyChildren,
			data: {},
			params: {}
		});
		try {
			expect(document.head.querySelectorAll('link[href*="fonts.googleapis.com"]')).toHaveLength(0);
			expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(0);
			expect(document.head.querySelector('link[rel="icon"]')).not.toBeNull();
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
