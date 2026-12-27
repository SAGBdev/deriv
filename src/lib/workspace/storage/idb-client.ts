export const DB_NAME = 'deriv-scratchpad';
export const DB_VERSION = 1;
export const STATE_STORE = 'state';
export const IMAGES_STORE = 'images';
export const LEGACY_STATE_KEY = 'current';
export const META_KEY = 'meta';
export const STROKES_KEY = 'strokes';
export const IMAGE_SIZES_KEY = 'imageSizes';

let cachedDb: IDBDatabase | null = null;
let openDbPromise: Promise<IDBDatabase | null> | null = null;
let openGeneration = 0;

function closeQuietly(db: IDBDatabase): void {
	try {
		db.close();
	} catch {
		// Ignore close errors
	}
}

export function abortTxQuietly(tx: IDBTransaction): void {
	try {
		tx.abort();
	} catch {
		// Ignore abort errors
	}
}

export function clearCachedDb(): void {
	openGeneration += 1;
	if (cachedDb) {
		closeQuietly(cachedDb);
		cachedDb = null;
	}
	openDbPromise = null;
}

export function openDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') return Promise.resolve(null);
	if (cachedDb) return Promise.resolve(cachedDb);
	if (openDbPromise) return openDbPromise;

	const gen = openGeneration;
	openDbPromise = new Promise((resolve) => {
		try {
			const request = indexedDB.open(DB_NAME, DB_VERSION);
			request.onupgradeneeded = () => {
				const db = request.result;
				if (!db.objectStoreNames.contains(STATE_STORE)) db.createObjectStore(STATE_STORE);
				if (!db.objectStoreNames.contains(IMAGES_STORE)) db.createObjectStore(IMAGES_STORE);
			};
			request.onsuccess = () => {
				const db = request.result;
				if (gen !== openGeneration) {
					closeQuietly(db);
					return resolve(null);
				}
				if (
					!db.objectStoreNames.contains(STATE_STORE) ||
					!db.objectStoreNames.contains(IMAGES_STORE)
				) {
					closeQuietly(db);
					openDbPromise = null;
					void deleteCanvasDatabase().catch(() => {});
					return resolve(null);
				}
				db.onclose = () => {
					if (cachedDb === db) cachedDb = null;
				};
				db.onversionchange = () => {
					closeQuietly(db);
					if (cachedDb === db) cachedDb = null;
				};
				cachedDb = db;
				openDbPromise = null;
				resolve(db);
			};
			request.onerror = () => {
				if (gen === openGeneration) openDbPromise = null;
				resolve(null);
			};
		} catch {
			if (gen === openGeneration) openDbPromise = null;
			resolve(null);
		}
	});
	return openDbPromise;
}

export function readReq(store: IDBObjectStore, key: IDBValidKey): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const req = store.get(key);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
	});
}

export function readAllKeysReq(store: IDBObjectStore): Promise<IDBValidKey[]> {
	return new Promise((resolve, reject) => {
		const req = store.getAllKeys();
		req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB getAllKeys failed'));
	});
}

/** Runs an IndexedDB request callback synchronously inside an active transaction to avoid TransactionInactiveError. */
export function readInTx<T>(
	tx: IDBTransaction,
	request: IDBRequest<T>,
	onSuccess: (result: T) => void,
	abortOnError = true
): void {
	request.onsuccess = () => onSuccess(request.result);
	request.onerror = () => {
		if (abortOnError) {
			abortTxQuietly(tx);
		}
	};
}

/** Issues two IndexedDB requests in parallel inside an active transaction and invokes onSuccess once both resolve. */
export function readPairInTx<A, B>(
	tx: IDBTransaction,
	reqA: IDBRequest<A>,
	reqB: IDBRequest<B>,
	onSuccess: (resultA: A, resultB: B) => void,
	abortOnError = true
): void {
	let doneA = false;
	let doneB = false;
	let resultA!: A;
	let resultB!: B;
	const finish = () => {
		if (doneA && doneB) {
			onSuccess(resultA, resultB);
		}
	};
	readInTx(
		tx,
		reqA,
		(value) => {
			resultA = value;
			doneA = true;
			finish();
		},
		abortOnError
	);
	readInTx(
		tx,
		reqB,
		(value) => {
			resultB = value;
			doneB = true;
			finish();
		},
		abortOnError
	);
}

export function runWriteTx(
	db: IDBDatabase,
	stores: string | string[],
	fn: (tx: IDBTransaction) => void
): Promise<boolean> {
	return new Promise<boolean>((resolve) => {
		try {
			const tx = db.transaction(stores, 'readwrite');
			fn(tx);
			tx.oncomplete = () => resolve(true);
			tx.onerror = () => resolve(false);
			tx.onabort = () => resolve(false);
		} catch {
			resolve(false);
		}
	});
}

export async function deleteCanvasDatabase(): Promise<void> {
	clearCachedDb();
	if (typeof indexedDB === 'undefined') return;
	await new Promise<void>((resolve, reject) => {
		try {
			const req = indexedDB.deleteDatabase(DB_NAME);
			req.onsuccess = () => resolve();
			req.onerror = () => reject(req.error ?? new Error('Failed to delete canvas database.'));
			req.onblocked = () =>
				reject(new Error('Canvas database deletion is blocked by another open tab.'));
		} catch (err) {
			reject(err instanceof Error ? err : new Error('Failed to delete canvas database.'));
		}
	});
}
