import { svelteDevtools } from '@sveltejs/vite-devtools-svelte';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import katex from 'katex';
import type { Plugin } from 'vite';
import {
	CANVAS_DEMO_LATEX,
	CHAIN_PREVIEW_LATEX
} from './src/lib/components/landing/landing-math.ts';

const LANDING_KATEX_VIRTUAL_ID = 'virtual:landing-katex';
const RESOLVED_LANDING_KATEX_VIRTUAL_ID = `\0${LANDING_KATEX_VIRTUAL_ID}`;

function landingKatexPlugin(): Plugin {
	return {
		name: 'deriv-landing-katex',
		resolveId(id) {
			if (id === LANDING_KATEX_VIRTUAL_ID) {
				return RESOLVED_LANDING_KATEX_VIRTUAL_ID;
			}
		},
		load(id) {
			if (id !== RESOLVED_LANDING_KATEX_VIRTUAL_ID) return;

			const canvasDemoHtml = Object.fromEntries(
				Object.entries(CANVAS_DEMO_LATEX).map(([key, latex]) => [
					key,
					katex.renderToString(latex, {
						displayMode: true,
						throwOnError: false,
						strict: false
					})
				])
			);

			const chainPreviewHtml = {
				step1: katex.renderToString(CHAIN_PREVIEW_LATEX.step1, {
					displayMode: false,
					throwOnError: false,
					strict: false
				}),
				step2: katex.renderToString(CHAIN_PREVIEW_LATEX.step2, {
					displayMode: false,
					throwOnError: false,
					strict: false
				})
			};

			return [
				`export const CANVAS_DEMO_KATEX_HTML = ${JSON.stringify(canvasDemoHtml)};`,
				`export const CHAIN_PREVIEW_KATEX_HTML = ${JSON.stringify(chainPreviewHtml)};`
			].join('\n');
		}
	};
}

export default defineConfig({
	plugins: [
		landingKatexPlugin(),
		svelteDevtools(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({
				fallback: '200.html'
			})
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	},
	devtools: { apply: 'serve', clientAuth: true }
});
