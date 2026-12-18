import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Connect, ViteDevServer } from 'vite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localDevModelsPlugin, resolveLocalModelPath } from '../vite.config';

interface MiddlewareResponse {
	statusCode: number;
	headers: http.IncomingHttpHeaders;
	body: string;
	fellThrough: boolean;
}

function createMiddlewareHandler(modelsDir: string, base = '/'): Connect.NextHandleFunction {
	const plugin = localDevModelsPlugin(modelsDir);
	const configureServer = plugin.configureServer;
	if (typeof configureServer !== 'function') {
		throw new Error('localDevModelsPlugin must define configureServer as a function');
	}

	let handler: Connect.NextHandleFunction | undefined;
	const mockServer = {
		config: { base },
		middlewares: {
			use(fn: Connect.NextHandleFunction) {
				handler = fn;
			}
		}
	} as unknown as ViteDevServer;

	void configureServer.call({} as never, mockServer);
	if (!handler) {
		throw new Error('localDevModelsPlugin did not register a middleware');
	}
	return handler;
}

async function sendRequest(
	handler: Connect.NextHandleFunction,
	urlPath: string,
	method: 'GET' | 'HEAD' | 'POST' = 'GET'
): Promise<MiddlewareResponse> {
	let fellThrough = false;

	const server = http.createServer((req, res) => {
		handler(req, res, () => {
			fellThrough = true;
			res.statusCode = 404;
			res.end('NEXT_FALLTHROUGH');
		});
	});

	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const address = server.address();
	if (!address || typeof address === 'string') {
		server.close();
		throw new Error('Failed to bind ephemeral port');
	}

	try {
		return await new Promise<MiddlewareResponse>((resolve, reject) => {
			const req = http.request(
				{
					hostname: '127.0.0.1',
					port: address.port,
					path: urlPath,
					method,
					agent: false
				},
				(res) => {
					const chunks: Buffer[] = [];
					res.on('data', (chunk: Buffer) => chunks.push(chunk));
					res.on('end', () => {
						resolve({
							statusCode: res.statusCode ?? 0,
							headers: res.headers,
							body: Buffer.concat(chunks).toString('utf8'),
							fellThrough
						});
					});
				}
			);
			req.on('error', reject);
			req.end();
		});
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}

describe('resolveLocalModelPath', () => {
	let tmpRoot: string;
	let modelsDir: string;
	let externalDir: string;

	beforeEach(() => {
		tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'deriv-local-models-'));
		modelsDir = path.join(tmpRoot, '.local-models');
		externalDir = path.join(tmpRoot, 'outside');
		fs.mkdirSync(path.join(modelsDir, 'nested'), { recursive: true });
		fs.mkdirSync(externalDir, { recursive: true });
	});

	afterEach(() => {
		fs.rmSync(tmpRoot, { recursive: true, force: true });
	});

	it('resolves regular files inside the models directory', () => {
		const targetFile = path.join(modelsDir, 'nested', 'config.json');
		fs.writeFileSync(targetFile, '{"ok":true}');

		const result = resolveLocalModelPath(modelsDir, 'nested/config.json');
		expect(result).toEqual({
			status: 'ok',
			path: fs.realpathSync(targetFile)
		});
	});

	it('rejects lexical ../ traversal with forbidden', () => {
		fs.writeFileSync(path.join(externalDir, 'secret.txt'), 'secret');

		expect(resolveLocalModelPath(modelsDir, '../outside/secret.txt')).toEqual({
			status: 'forbidden'
		});
		expect(resolveLocalModelPath(modelsDir, 'nested/../../outside/secret.txt')).toEqual({
			status: 'forbidden'
		});
	});

	it('rejects symlinks pointing outside the models directory with forbidden', () => {
		const secretFile = path.join(externalDir, 'canary.txt');
		fs.writeFileSync(secretFile, 'CANARY_SECRET');
		fs.symlinkSync(secretFile, path.join(modelsDir, 'canary-link.txt'));

		expect(resolveLocalModelPath(modelsDir, 'canary-link.txt')).toEqual({
			status: 'forbidden'
		});
	});

	it('rejects files accessed through a symlinked external directory with forbidden', () => {
		const secretFile = path.join(externalDir, 'canary.txt');
		fs.writeFileSync(secretFile, 'CANARY_SECRET');
		fs.symlinkSync(externalDir, path.join(modelsDir, 'ext-dir'));

		expect(resolveLocalModelPath(modelsDir, 'ext-dir/canary.txt')).toEqual({
			status: 'forbidden'
		});
	});

	it('allows symlinks whose canonical target stays inside the models directory', () => {
		const targetFile = path.join(modelsDir, 'nested', 'vocab.txt');
		fs.writeFileSync(targetFile, 'alpha\nbeta\n');
		fs.symlinkSync(targetFile, path.join(modelsDir, 'vocab-alias.txt'));

		expect(resolveLocalModelPath(modelsDir, 'vocab-alias.txt')).toEqual({
			status: 'ok',
			path: fs.realpathSync(targetFile)
		});
	});

	it('supports .local-models itself being a symlink while blocking escapes', () => {
		const sharedDir = path.join(tmpRoot, 'shared-models');
		const linkedModelsDir = path.join(tmpRoot, 'symlinked-local-models');
		fs.mkdirSync(sharedDir, { recursive: true });
		fs.symlinkSync(sharedDir, linkedModelsDir);

		const sharedModel = path.join(sharedDir, 'model.json');
		fs.writeFileSync(sharedModel, '{}');
		const secretFile = path.join(externalDir, 'secret.txt');
		fs.writeFileSync(secretFile, 'SECRET');
		fs.symlinkSync(secretFile, path.join(sharedDir, 'escape.txt'));

		expect(resolveLocalModelPath(linkedModelsDir, 'model.json')).toEqual({
			status: 'ok',
			path: fs.realpathSync(sharedModel)
		});
		expect(resolveLocalModelPath(linkedModelsDir, 'escape.txt')).toEqual({
			status: 'forbidden'
		});
	});

	it('returns not_found for missing files, broken symlinks, and missing root directory', () => {
		fs.symlinkSync(
			path.join(externalDir, 'does-not-exist.txt'),
			path.join(modelsDir, 'broken.txt')
		);

		expect(resolveLocalModelPath(modelsDir, 'missing.onnx')).toEqual({ status: 'not_found' });
		expect(resolveLocalModelPath(modelsDir, 'broken.txt')).toEqual({ status: 'not_found' });
		expect(resolveLocalModelPath(path.join(tmpRoot, 'nonexistent-root'), 'model.json')).toEqual({
			status: 'not_found'
		});
	});
});

describe('localDevModelsPlugin middleware', () => {
	let tmpRoot: string;
	let modelsDir: string;
	let externalDir: string;

	beforeEach(() => {
		tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'deriv-local-models-mw-'));
		modelsDir = path.join(tmpRoot, '.local-models');
		externalDir = path.join(tmpRoot, 'outside');
		fs.mkdirSync(path.join(modelsDir, 'sub'), { recursive: true });
		fs.mkdirSync(externalDir, { recursive: true });
	});

	afterEach(() => {
		fs.rmSync(tmpRoot, { recursive: true, force: true });
	});

	it('serves normal files with Content-Type and Content-Length on GET and HEAD', async () => {
		fs.writeFileSync(path.join(modelsDir, 'config.json'), '{"version":1}');
		const handler = createMiddlewareHandler(modelsDir);

		const getRes = await sendRequest(handler, '/models/config.json', 'GET');
		expect(getRes.statusCode).toBe(200);
		expect(getRes.fellThrough).toBe(false);
		expect(getRes.headers['content-type']).toBe('application/json; charset=utf-8');
		expect(getRes.headers['content-length']).toBe('13');
		expect(getRes.body).toBe('{"version":1}');

		const headRes = await sendRequest(handler, '/models/config.json', 'HEAD');
		expect(headRes.statusCode).toBe(200);
		expect(headRes.headers['content-type']).toBe('application/json; charset=utf-8');
		expect(headRes.headers['content-length']).toBe('13');
		expect(headRes.body).toBe('');
	});

	it('returns 403 Forbidden for lexical ../ traversal', async () => {
		fs.writeFileSync(path.join(externalDir, 'secret.txt'), 'TOP_SECRET');
		const handler = createMiddlewareHandler(modelsDir);

		const res = await sendRequest(handler, '/models/%2e%2e/outside/secret.txt');
		expect(res.statusCode).toBe(403);
		expect(res.fellThrough).toBe(false);
		expect(res.body).toBe('Forbidden');
	});

	it('returns 403 Forbidden for external symlinks inside .local-models', async () => {
		const canaryFile = path.join(externalDir, 'canary-marker.txt');
		fs.writeFileSync(canaryFile, 'SYMLINK_TRAVERSAL_CANARY_MARKER_9f8e7d\n');
		fs.symlinkSync(canaryFile, path.join(modelsDir, 'canary-link.txt'));
		const handler = createMiddlewareHandler(modelsDir);

		const res = await sendRequest(handler, '/models/canary-link.txt');
		expect(res.statusCode).toBe(403);
		expect(res.fellThrough).toBe(false);
		expect(res.body).toBe('Forbidden');
		expect(res.body).not.toContain('SYMLINK_TRAVERSAL_CANARY_MARKER_9f8e7d');
	});

	it('serves internal symlinks inside .local-models with HTTP 200', async () => {
		const realFile = path.join(modelsDir, 'sub', 'tokenizer.txt');
		fs.writeFileSync(realFile, 'token-data');
		fs.symlinkSync(realFile, path.join(modelsDir, 'tokenizer-link.txt'));
		const handler = createMiddlewareHandler(modelsDir);

		const res = await sendRequest(handler, '/models/tokenizer-link.txt');
		expect(res.statusCode).toBe(200);
		expect(res.fellThrough).toBe(false);
		expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
		expect(res.body).toBe('token-data');
	});

	it('calls next() for missing files, directories, and when .local-models does not exist', async () => {
		const handler = createMiddlewareHandler(modelsDir);

		const missingRes = await sendRequest(handler, '/models/does-not-exist.onnx');
		expect(missingRes.fellThrough).toBe(true);

		const dirRes = await sendRequest(handler, '/models/sub');
		expect(dirRes.fellThrough).toBe(true);

		const absentRootHandler = createMiddlewareHandler(path.join(tmpRoot, 'absent-models'));
		const absentRootRes = await sendRequest(absentRootHandler, '/models/config.json');
		expect(absentRootRes.fellThrough).toBe(true);
	});
});
