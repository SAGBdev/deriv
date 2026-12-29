import fs from 'node:fs';
import path from 'node:path';
import { svelteDevtools } from '@sveltejs/vite-devtools-svelte';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import type { Plugin } from 'vite';

const LOCAL_MODELS_DIR = path.resolve(import.meta.dirname, '.local-models');
const PACKAGE_JSON = JSON.parse(
	fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf-8')
) as { version: string };

const MODEL_CONTENT_TYPES: Record<string, string> = {
	'.json': 'application/json; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.onnx': 'application/octet-stream',
	'.onnx_data': 'application/octet-stream',
	'.wasm': 'application/wasm'
};

export type LocalModelResolution =
	{ status: 'ok'; path: string } | { status: 'forbidden' } | { status: 'not_found' };

function isPathWithin(rootDir: string, targetPath: string): boolean {
	const prefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
	return targetPath === rootDir || targetPath.startsWith(prefix);
}

export function resolveLocalModelPath(modelsDir: string, relPath: string): LocalModelResolution {
	const normalizedRoot = path.resolve(modelsDir);
	const resolved = path.resolve(normalizedRoot, relPath);
	if (!isPathWithin(normalizedRoot, resolved)) {
		return { status: 'forbidden' };
	}

	let realModelsDir: string;
	try {
		realModelsDir = fs.realpathSync(normalizedRoot);
	} catch {
		return { status: 'not_found' };
	}

	let realTarget: string;
	try {
		realTarget = fs.realpathSync(resolved);
	} catch {
		return { status: 'not_found' };
	}

	if (!isPathWithin(realModelsDir, realTarget)) {
		return { status: 'forbidden' };
	}

	return { status: 'ok', path: realTarget };
}

export function localDevModelsPlugin(modelsDir = LOCAL_MODELS_DIR): Plugin {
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

				const resolution = resolveLocalModelPath(modelsDir, relPath);
				if (resolution.status === 'forbidden') {
					res.statusCode = 403;
					res.end('Forbidden');
					return;
				}
				if (resolution.status === 'not_found') {
					next();
					return;
				}

				let fd: number;
				try {
					fd = fs.openSync(resolution.path, 'r');
				} catch {
					next();
					return;
				}

				let stat: fs.Stats;
				try {
					stat = fs.fstatSync(fd);
				} catch {
					fs.closeSync(fd);
					next();
					return;
				}
				if (!stat.isFile()) {
					fs.closeSync(fd);
					next();
					return;
				}

				const ext = path.extname(resolution.path).toLowerCase();
				res.setHeader('Content-Type', MODEL_CONTENT_TYPES[ext] ?? 'application/octet-stream');
				res.setHeader('Content-Length', String(stat.size));
				if (req.method === 'HEAD') {
					fs.closeSync(fd);
					res.end();
					return;
				}
				const stream = fs.createReadStream(resolution.path, { fd, autoClose: true });
				stream.on('error', () => {
					if (!res.headersSent) {
						res.statusCode = 500;
						res.end('Internal Server Error');
					} else {
						res.destroy();
					}
				});
				res.on('close', () => {
					if (!stream.destroyed) {
						stream.destroy();
					}
				});
				stream.pipe(res);
			});
		}
	};
}

export default defineConfig({
	define: {
		__APP_VERSION__: JSON.stringify(PACKAGE_JSON.version)
	},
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
			inlineStyleThreshold: 2048,
			paths: {
				base: (process.env.BASE_PATH as '' | `/${string}` | undefined) ?? ''
			},
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'script-src': ['self', 'wasm-unsafe-eval'],
					'style-src': ['self', 'unsafe-inline'],
					'font-src': ['self', 'data:'],
					'img-src': ['self', 'blob:', 'data:'],
					'media-src': ['self', 'blob:'],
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
