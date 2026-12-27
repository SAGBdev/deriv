import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	clearCachedDb,
	readAllKeysReq,
	readInTx,
	readPairInTx,
	readReq,
	runWriteTx
} from './idb-client.ts';

function makeRequest<T>(value: T, error: Error | null = null) {
	const req = {
		result: value,
		error,
		onsuccess: null as (() => void) | null,
		onerror: null as (() => void) | null
	};
	queueMicrotask(() => {
		if (error) {
			req.onerror?.();
		} else {
			req.onsuccess?.();
		}
	});
	return req as unknown as IDBRequest<T>;
}

describe('storage/idb-client', () => {
	afterEach(() => {
		clearCachedDb();
		vi.unstubAllGlobals();
	});

	it('resolves readReq and readAllKeysReq and rejects on request error', async () => {
		const okStore = {
			get: () => makeRequest('value-1'),
			getAllKeys: () => makeRequest(['k1', 'k2'])
		} as unknown as IDBObjectStore;

		expect(await readReq(okStore, 'k1')).toBe('value-1');
		expect(await readAllKeysReq(okStore)).toEqual(['k1', 'k2']);

		const failStore = {
			get: () => makeRequest(undefined, new Error('read boom')),
			getAllKeys: () => makeRequest([], new Error('keys boom'))
		} as unknown as IDBObjectStore;

		await expect(readReq(failStore, 'k1')).rejects.toThrow('read boom');
		await expect(readAllKeysReq(failStore)).rejects.toThrow('keys boom');
	});

	it('runs parallel requests with readPairInTx and aborts tx on error when requested', async () => {
		const abortSpy = vi.fn();
		const tx = { abort: abortSpy } as unknown as IDBTransaction;
		const pairPromise = new Promise<[string[], number[]]>((resolve) => {
			readPairInTx(tx, makeRequest(['a', 'b']), makeRequest([10, 20]), (a, b) => resolve([a, b]));
		});
		expect(await pairPromise).toEqual([
			['a', 'b'],
			[10, 20]
		]);
		expect(abortSpy).not.toHaveBeenCalled();

		const abortTxSpy = vi.fn();
		const abortTx = { abort: abortTxSpy } as unknown as IDBTransaction;
		readInTx(abortTx, makeRequest('ignored', new Error('fail')), () => {});
		await vi.waitFor(() => {
			expect(abortTxSpy).toHaveBeenCalledTimes(1);
		});

		const tolerantAbortSpy = vi.fn();
		const tolerantTx = { abort: tolerantAbortSpy } as unknown as IDBTransaction;
		readInTx(tolerantTx, makeRequest('ignored', new Error('fail')), () => {}, false);
		await Promise.resolve();
		expect(tolerantAbortSpy).not.toHaveBeenCalled();
	});

	it('returns true on commit and false on error, abort, or synchronous throw in runWriteTx', async () => {
		const commitDb = {
			transaction: () => {
				const tx = {
					oncomplete: null as (() => void) | null,
					onerror: null as (() => void) | null,
					onabort: null as (() => void) | null
				};
				queueMicrotask(() => tx.oncomplete?.());
				return tx;
			}
		} as unknown as IDBDatabase;
		expect(await runWriteTx(commitDb, 'state', () => {})).toBe(true);

		const abortDb = {
			transaction: () => {
				const tx = {
					oncomplete: null as (() => void) | null,
					onerror: null as (() => void) | null,
					onabort: null as (() => void) | null
				};
				queueMicrotask(() => tx.onabort?.());
				return tx;
			}
		} as unknown as IDBDatabase;
		expect(await runWriteTx(abortDb, 'state', () => {})).toBe(false);

		const throwDb = {
			transaction: () => {
				throw new Error('sync failure');
			}
		} as unknown as IDBDatabase;
		expect(await runWriteTx(throwDb, 'state', () => {})).toBe(false);
	});
});
