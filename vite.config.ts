import fs from 'node:fs';
import path from 'node:path';
import { svelteDevtools } from '@sveltejs/vite-devtools-svelte';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import type { Plugin } from 'vite';
const LOCAL_MODELS_DIR = path.resolve(import.meta.dirname, '.local-models');

const MODEL_CONTENT_TYPES: Record<string, string> = {
	'.json': 'application/json; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.onnx': 'application/octet-stream',
	'.onnx_data': 'application/octet-stream',
	'.wasm': 'application/wasm'
};

function localDevModelsPlugin(): Plugin {
	return {
		name: 'deriv-local-dev-models',
		apply: 'serve',
		configureServer(server) {
			const base = server.config.base.endsWith('/') ? server.config.base : `${server.config.base}/`;
			const modelsPrefix = `${base}models/`;

			server.middlewares.use((req, res, next) => {
				if (req.method !== 'GET' && req.method !== 'HEAD') {
					next();
					return;
				}
				const urlPath = (req.url ?? '').split(/[?#]/, 1)[0];
				if (!urlPath.startsWith(modelsPrefix)) {
					next();
					return;
				}

				let relPath: string;
				try {
					relPath = decodeURIComponent(urlPath.slice(modelsPrefix.length));
				} catch {
					next();
					return;
				}

				const resolved = path.resolve(LOCAL_MODELS_DIR, relPath);
				if (
					resolved !== LOCAL_MODELS_DIR &&
					!resolved.startsWith(`${LOCAL_MODELS_DIR}${path.sep}`)
				) {
					res.statusCode = 403;
					res.end('Forbidden');
					return;
				}

				let stat: fs.Stats;
				try {
					stat = fs.statSync(resolved);
				} catch {
					next();
					return;
				}
				if (!stat.isFile()) {
					next();
					return;
				}

				const ext = path.extname(resolved).toLowerCase();
				res.setHeader('Content-Type', MODEL_CONTENT_TYPES[ext] ?? 'application/octet-stream');
				res.setHeader('Content-Length', String(stat.size));
				if (req.method === 'HEAD') {
					res.end();
					return;
				}
				fs.createReadStream(resolved).pipe(res);
			});
		}
	};
}

export default defineConfig({
	plugins: [
		localDevModelsPlugin(),
		svelteDevtools(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({
				fallback: '404.html'
			}),
			paths: {
				base: (process.env.BASE_PATH as '' | `/${string}` | undefined) ?? ''
			},
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self', 'wasm-unsafe-eval'],
					'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
					'font-src': ['self', 'data:', 'https://fonts.gstatic.com'],
					'img-src': ['self', 'blob:', 'data:'],
					'media-src': ['self', 'blob:', 'mediastream:'],
					'worker-src': ['self', 'blob:'],
					// Non-localhost custom Ollama endpoints must be explicitly added here if used.
					'connect-src': [
						'self',
						'blob:',
						'data:',
						'https://huggingface.co',
						'https://*.hf.co',
						'https://cdn.jsdelivr.net',
						'https://generativelanguage.googleapis.com',
						'https://api.openai.com',
						'http://localhost:*',
						'http://127.0.0.1:*'
					],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self']
				}
			}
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
