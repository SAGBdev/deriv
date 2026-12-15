import type { Camera, Rect, Stroke } from './types';

const DB_NAME = 'deriv-v1';
const DB_VERSION = 1;
const STORE_NAME = 'scratchpad';
const DEFAULT_KEY = 'default';

export const MAX_PERSISTED_SCREENSHOT_BYTES = 10 * 1024 * 1024;

export interface PersistedCaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	latex: string;
	ocrNote: string | null;
	screenshotBlob?: Blob;
}

export interface PersistedCanvasState {
	strokes: Stroke[];
	camera: Camera;
	captures: PersistedCaptureGroup[];
	updatedAt: number;
}

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isValidRect(value: unknown): value is Rect {
	if (typeof value !== 'object' || value === null) return false;
	const rect = value as Record<string, unknown>;
	return (
		isFiniteNumber(rect.x) &&
		isFiniteNumber(rect.y) &&
		isFiniteNumber(rect.width) &&
		isFiniteNumber(rect.height)
	);
}

function isValidCamera(value: unknown): value is Camera {
	if (typeof value !== 'object' || value === null) return false;
	const camera = value as Record<string, unknown>;
	return (
		isFiniteNumber(camera.x) &&
		isFiniteNumber(camera.y) &&
		isFiniteNumber(camera.zoom) &&
		camera.zoom > 0
	);
}

function isValidStroke(value: unknown): value is Stroke {
	if (typeof value !== 'object' || value === null) return false;
	const stroke = value as Record<string, unknown>;
	if (
		typeof stroke.id !== 'string' ||
		typeof stroke.color !== 'string' ||
		!isFiniteNumber(stroke.baseWidth) ||
		!isValidRect(stroke.bounds) ||
		!Array.isArray(stroke.points)
	) {
		return false;
	}
	return stroke.points.every((point) => {
		if (typeof point !== 'object' || point === null) return false;
		const p = point as Record<string, unknown>;
		return isFiniteNumber(p.x) && isFiniteNumber(p.y) && isFiniteNumber(p.pressure);
	});
}

function parsePersistedCapture(value: unknown): PersistedCaptureGroup | null {
	if (typeof value !== 'object' || value === null) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		!isValidRect(item.rect) ||
		typeof item.modelLabel !== 'string' ||
		typeof item.latex !== 'string'
	) {
		return null;
	}
	const ocrNote = typeof item.ocrNote === 'string' ? item.ocrNote : null;
	const screenshotBlob =
		typeof Blob !== 'undefined' && item.screenshotBlob instanceof Blob
			? item.screenshotBlob
			: undefined;

	return {
		id: item.id,
		rect: {
			x: item.rect.x,
			y: item.rect.y,
			width: item.rect.width,
			height: item.rect.height
		},
		modelLabel: item.modelLabel,
		latex: item.latex,
		ocrNote,
		...(screenshotBlob ? { screenshotBlob } : {})
	};
}

export function parsePersistedCanvasState(value: unknown): PersistedCanvasState | null {
	if (typeof value !== 'object' || value === null) return null;
	const record = value as Record<string, unknown>;
	if (!Array.isArray(record.strokes) || !isValidCamera(record.camera)) {
		return null;
	}

	const strokes = record.strokes.filter(isValidStroke);
	const rawCaptures = Array.isArray(record.captures) ? record.captures : [];
	const captures: PersistedCaptureGroup[] = [];
	for (const entry of rawCaptures) {
		const parsed = parsePersistedCapture(entry);
		if (parsed) {
			captures.push(parsed);
		}
	}

	return {
		strokes,
		camera: {
			x: record.camera.x,
			y: record.camera.y,
			zoom: record.camera.zoom
		},
		captures,
		updatedAt: isFiniteNumber(record.updatedAt) ? record.updatedAt : Date.now()
	};
}

/**
 * Enforces a strict total byte cap on persisted screenshot blobs.
 * Retains the newest screenshots first; older captures exceeding the budget
 * keep their rect and LaTeX metadata without the image blob.
 */
export function applyScreenshotStorageBudget(
	captures: readonly PersistedCaptureGroup[],
	maxBytes: number = MAX_PERSISTED_SCREENSHOT_BYTES
): PersistedCaptureGroup[] {
	const budget = Math.max(0, maxBytes);
	let usedBytes = 0;
	const result = new Array<PersistedCaptureGroup>(captures.length);

	for (let i = captures.length - 1; i >= 0; i--) {
		const item = captures[i];
		const base: PersistedCaptureGroup = {
			id: item.id,
			rect: {
				x: item.rect.x,
				y: item.rect.y,
				width: item.rect.width,
				height: item.rect.height
			},
			modelLabel: item.modelLabel,
			latex: item.latex,
			ocrNote: item.ocrNote
		};

		if (item.screenshotBlob && item.screenshotBlob.size > 0) {
			if (usedBytes + item.screenshotBlob.size <= budget) {
				usedBytes += item.screenshotBlob.size;
				base.screenshotBlob = item.screenshotBlob;
			}
		}

		result[i] = base;
	}

	return result;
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

function putPayload(db: IDBDatabase, payload: PersistedCanvasState): Promise<boolean> {
	return new Promise((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			tx.objectStore(STORE_NAME).put(payload, DEFAULT_KEY);
			tx.oncomplete = () => resolve(true);
			tx.onerror = () => resolve(false);
			tx.onabort = () => resolve(false);
		} catch {
			resolve(false);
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
				resolve(parsePersistedCanvasState(req.result));
			};
			req.onerror = () => resolve(null);
			tx.oncomplete = () => db.close();
			tx.onerror = () => db.close();
		} catch {
			db.close();
			resolve(null);
		}
	});
}

export async function saveCanvasState(
	strokes: readonly Stroke[],
	camera: Camera,
	captures: readonly PersistedCaptureGroup[] = []
): Promise<void> {
	const db = await openDb();
	if (!db) return;

	const serializedStrokes = strokes.map((s) => ({
		id: s.id,
		color: s.color,
		baseWidth: s.baseWidth,
		bounds: { ...s.bounds },
		points: s.points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure }))
	}));
	const serializedCamera: Camera = { x: camera.x, y: camera.y, zoom: camera.zoom };
	const budgetedCaptures = applyScreenshotStorageBudget(captures);

	const payload: PersistedCanvasState = {
		strokes: serializedStrokes,
		camera: serializedCamera,
		captures: budgetedCaptures,
		updatedAt: Date.now()
	};

	try {
		const saved = await putPayload(db, payload);
		if (!saved && budgetedCaptures.some((c) => c.screenshotBlob)) {
			// Quota fallback: preserve strokes and LaTeX metadata without screenshot blobs
			await putPayload(db, {
				...payload,
				captures: applyScreenshotStorageBudget(budgetedCaptures, 0)
			});
		}
	} finally {
		db.close();
	}
}

export async function clearCanvasState(): Promise<void> {
	const db = await openDb();
	if (!db) return;

	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			tx.objectStore(STORE_NAME).delete(DEFAULT_KEY);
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

export async function deleteCanvasDatabase(): Promise<void> {
	if (typeof indexedDB === 'undefined') return;

	await new Promise<void>((resolve) => {
		try {
			const req = indexedDB.deleteDatabase(DB_NAME);
			req.onsuccess = () => resolve();
			req.onerror = () => resolve();
			req.onblocked = () => resolve();
		} catch {
			resolve();
		}
	});
}
