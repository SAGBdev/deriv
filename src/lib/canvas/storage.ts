import type { Camera, Stroke } from './types';

const DB_NAME = 'deriv-v1';
const DB_VERSION = 1;
const STORE_NAME = 'scratchpad';
const DEFAULT_KEY = 'default';

export interface PersistedCanvasState {
	strokes: Stroke[];
	camera: Camera;
	updatedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') {
		return Promise.resolve(null);
	}

	return new Promise((resolve) => {
		try {
			const request = indexedDB.open(DB_NAME, DB_VERSION);

			request.onupgradeneeded = () => {
				const db = request.result;
				if (!db.objectStoreNames.contains(STORE_NAME)) {
					db.createObjectStore(STORE_NAME);
				}
			};

			request.onsuccess = () => resolve(request.result);
			request.onerror = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

export async function loadCanvasState(): Promise<PersistedCanvasState | null> {
	const db = await openDb();
	if (!db) return null;

	return new Promise((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readonly');
			const req = tx.objectStore(STORE_NAME).get(DEFAULT_KEY);
			req.onsuccess = () => {
				const value = req.result as PersistedCanvasState | undefined;
				if (value && Array.isArray(value.strokes) && value.camera) {
					resolve(value);
				} else {
					resolve(null);
				}
			};
			req.onerror = () => resolve(null);
			tx.oncomplete = () => db.close();
		} catch {
			db.close();
			resolve(null);
		}
	});
}

export async function saveCanvasState(strokes: readonly Stroke[], camera: Camera): Promise<void> {
	const db = await openDb();
	if (!db) return;

	const payload: PersistedCanvasState = {
		strokes: strokes.map((s) => ({
			id: s.id,
			color: s.color,
			baseWidth: s.baseWidth,
			bounds: { ...s.bounds },
			points: s.points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure }))
		})),
		camera: { x: camera.x, y: camera.y, zoom: camera.zoom },
		updatedAt: Date.now()
	};

	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			tx.objectStore(STORE_NAME).put(payload, DEFAULT_KEY);
			tx.oncomplete = () => {
				db.close();
				resolve();
			};
			tx.onerror = () => {
				db.close();
				resolve();
			};
		} catch {
			db.close();
			resolve();
		}
	});
}
