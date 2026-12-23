import type { Stroke } from '#lib/canvas/types.ts';
import {
	DB_NAME,
	DB_VERSION,
	IMAGES_STORE,
	STORE_NAME,
	STROKES_STORE,
	type PersistedCanvasImage
} from './storage-schema.ts';

let cachedDb: IDBDatabase | null = null;
let openDbPromise: Promise<IDBDatabase | null> | null = null;
let openGeneration = 0;

export function clearCachedDb(): void {
	openGeneration += 1;
	if (cachedDb) {
		try {
			cachedDb.close();
		} catch {
			// Ignore close errors
		}
		cachedDb = null;
	}
	openDbPromise = null;
}

export function openDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') {
		return Promise.resolve(null);
	}
	if (cachedDb) {
		return Promise.resolve(cachedDb);
	}
	if (openDbPromise) {
		return openDbPromise;
	}

	const gen = openGeneration;
	openDbPromise = new Promise((resolve) => {
		try {
			const request = indexedDB.open(DB_NAME, DB_VERSION);

			request.onupgradeneeded = () => {
				const db = request.result;
				if (!db.objectStoreNames.contains(STORE_NAME)) {
					db.createObjectStore(STORE_NAME);
				}
				if (!db.objectStoreNames.contains(STROKES_STORE)) {
					db.createObjectStore(STROKES_STORE, { keyPath: 'id' });
				}
				if (!db.objectStoreNames.contains(IMAGES_STORE)) {
					db.createObjectStore(IMAGES_STORE, { keyPath: 'id' });
				}
			};

			request.onsuccess = () => {
				const db = request.result;
				if (gen !== openGeneration) {
					try {
						db.close();
					} catch {
						// Ignore close errors
					}
					resolve(null);
					return;
				}
				db.onclose = () => {
					if (cachedDb === db) {
						cachedDb = null;
					}
				};
				db.onversionchange = () => {
					db.close();
					if (cachedDb === db) {
						cachedDb = null;
					}
				};
				cachedDb = db;
				openDbPromise = null;
				resolve(db);
			};
			request.onerror = () => {
				if (gen === openGeneration) {
					openDbPromise = null;
				}
				resolve(null);
			};
		} catch {
			if (gen === openGeneration) {
				openDbPromise = null;
			}
			resolve(null);
		}
	});

	return openDbPromise;
}

export function readRequest(store: IDBObjectStore, key: string): Promise<unknown> {
	return new Promise((resolve) => {
		try {
			const req = store.get(key);
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(undefined);
		} catch {
			resolve(undefined);
		}
	});
}

export function readAllRequest(store: IDBObjectStore): Promise<unknown[]> {
	return new Promise((resolve) => {
		try {
			const req = store.getAll();
			req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
			req.onerror = () => resolve([]);
		} catch {
			resolve([]);
		}
	});
}

export interface TransactionWritePlan {
	mainEntries: readonly (readonly [string, unknown])[];
	clearStrokesStore: boolean;
	putStrokes: readonly Stroke[];
	deleteStrokeIds: readonly string[];
	clearImagesStore: boolean;
	putImages: readonly PersistedCanvasImage[];
	deleteImageIds: readonly string[];
}

export function executeWritePlan(db: IDBDatabase, plan: TransactionWritePlan): Promise<boolean> {
	const storeNames: string[] = [STORE_NAME];
	const touchStrokes =
		plan.clearStrokesStore || plan.putStrokes.length > 0 || plan.deleteStrokeIds.length > 0;
	const touchImages =
		plan.clearImagesStore || plan.putImages.length > 0 || plan.deleteImageIds.length > 0;
	if (touchStrokes) storeNames.push(STROKES_STORE);
	if (touchImages) storeNames.push(IMAGES_STORE);

	return new Promise((resolve) => {
		try {
			const tx = db.transaction(storeNames, 'readwrite');
			const mainStore = tx.objectStore(STORE_NAME);
			for (const [key, value] of plan.mainEntries) {
				mainStore.put(value, key);
			}

			if (touchStrokes) {
				const strokesStore = tx.objectStore(STROKES_STORE);
				if (plan.clearStrokesStore) {
					strokesStore.clear();
				}
				for (const id of plan.deleteStrokeIds) {
					strokesStore.delete(id);
				}
				for (const stroke of plan.putStrokes) {
					strokesStore.put(stroke);
				}
			}

			if (touchImages) {
				const imagesStore = tx.objectStore(IMAGES_STORE);
				if (plan.clearImagesStore) {
					imagesStore.clear();
				}
				for (const id of plan.deleteImageIds) {
					imagesStore.delete(id);
				}
				for (const img of plan.putImages) {
					imagesStore.put(img);
				}
			}

			tx.oncomplete = () => resolve(true);
			tx.onerror = () => resolve(false);
			tx.onabort = () => resolve(false);
		} catch {
			resolve(false);
		}
	});
}
