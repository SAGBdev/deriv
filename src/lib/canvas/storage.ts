import type { OcrModelSelection } from '#lib/ocr/types.ts';
import type { Camera, Rect, Stroke } from './types';

const DB_NAME = 'deriv-v1';
const DB_VERSION = 1;
const STORE_NAME = 'scratchpad';
const DEFAULT_KEY = 'default';

export type StorageSlice = 'camera' | 'strokes' | 'captures' | 'links' | 'images';

const SLICE_KEYS = {
	camera: 'camera',
	strokes: 'strokes',
	captures: 'captures',
	links: 'links',
	images: 'images',
	meta: 'meta'
} as const;

export interface SaveCanvasSlicesInput {
	camera?: Camera;
	strokes?: readonly Stroke[];
	captures?: readonly PersistedCaptureGroup[];
	links?: readonly PersistedCaptureLink[];
	images?: readonly PersistedCanvasImage[];
}

export const MAX_PERSISTED_SCREENSHOT_BYTES = 10 * 1024 * 1024;

export interface PersistedCaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	modelOverride?: OcrModelSelection | null;
	latex: string;
	comment?: string;
	ocrNote: string | null;
}

export interface PersistedCaptureLink {
	id: string;
	fromId: string;
	toId: string;
	label: string;
}

export interface PersistedCanvasImage {
	id: string;
	rect: Rect;
	blob: Blob;
}

export interface PersistedCanvasState {
	strokes: Stroke[];
	camera: Camera;
	captures: PersistedCaptureGroup[];
	links: PersistedCaptureLink[];
	images: PersistedCanvasImage[];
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

function parsePersistedImage(value: unknown): PersistedCanvasImage | null {
	if (typeof value !== 'object' || value === null) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		!isValidRect(item.rect) ||
		typeof Blob === 'undefined' ||
		!(item.blob instanceof Blob)
	) {
		return null;
	}
	return {
		id: item.id,
		rect: {
			x: item.rect.x,
			y: item.rect.y,
			width: item.rect.width,
			height: item.rect.height
		},
		blob: item.blob
	};
}

function parsePersistedLink(value: unknown): PersistedCaptureLink | null {
	if (typeof value !== 'object' || value === null) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		typeof item.fromId !== 'string' ||
		typeof item.toId !== 'string' ||
		item.fromId === item.toId
	) {
		return null;
	}
	return {
		id: item.id,
		fromId: item.fromId,
		toId: item.toId,
		label: typeof item.label === 'string' ? item.label : ''
	};
}

function parseModelOverride(value: unknown): OcrModelSelection | null {
	if (typeof value !== 'object' || value === null) return null;
	const raw = value as Record<string, unknown>;
	if (
		raw.providerId === 'onnx-worker' &&
		typeof raw.onnxPresetId === 'string' &&
		raw.onnxPresetId
	) {
		return { providerId: 'onnx-worker', onnxPresetId: raw.onnxPresetId };
	}
	if (raw.providerId === 'ollama' || raw.providerId === 'byok' || raw.providerId === 'mock') {
		return { providerId: raw.providerId };
	}
	return null;
}

function parsePersistedCapture(
	value: unknown
): { capture: PersistedCaptureGroup; legacyImage?: PersistedCanvasImage } | null {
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
	const comment = typeof item.comment === 'string' ? item.comment : '';
	const modelOverride = parseModelOverride(item.modelOverride);
	const rect: Rect = {
		x: item.rect.x,
		y: item.rect.y,
		width: item.rect.width,
		height: item.rect.height
	};
	const legacyImage =
		typeof Blob !== 'undefined' && item.screenshotBlob instanceof Blob
			? { id: `${item.id}:image`, rect: { ...rect }, blob: item.screenshotBlob }
			: undefined;

	return {
		capture: {
			id: item.id,
			rect,
			modelLabel: item.modelLabel,
			modelOverride,
			latex: item.latex,
			comment,
			ocrNote
		},
		legacyImage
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
	const images: PersistedCanvasImage[] = [];

	const rawImages = Array.isArray(record.images) ? record.images : [];
	for (const entry of rawImages) {
		const parsed = parsePersistedImage(entry);
		if (parsed) {
			images.push(parsed);
		}
	}

	for (const entry of rawCaptures) {
		const parsed = parsePersistedCapture(entry);
		if (parsed) {
			captures.push(parsed.capture);
			if (parsed.legacyImage) {
				images.push(parsed.legacyImage);
			}
		}
	}

	const captureIds = new Set(captures.map((c) => c.id));
	const rawLinks = Array.isArray(record.links) ? record.links : [];
	const links: PersistedCaptureLink[] = [];
	for (const entry of rawLinks) {
		const parsed = parsePersistedLink(entry);
		if (parsed && captureIds.has(parsed.fromId) && captureIds.has(parsed.toId)) {
			links.push(parsed);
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
		links,
		images,
		updatedAt: isFiniteNumber(record.updatedAt) ? record.updatedAt : Date.now()
	};
}

/**
 * Enforces a strict total byte cap on persisted canvas images.
 * Retains the newest images first; older images exceeding the budget are dropped.
 */
export function applyImageStorageBudget(
	images: readonly PersistedCanvasImage[],
	maxBytes: number = MAX_PERSISTED_SCREENSHOT_BYTES
): PersistedCanvasImage[] {
	const budget = Math.max(0, maxBytes);
	let usedBytes = 0;
	const kept: PersistedCanvasImage[] = [];

	for (let i = images.length - 1; i >= 0; i--) {
		const item = images[i];
		if (item.blob.size > 0 && usedBytes + item.blob.size <= budget) {
			usedBytes += item.blob.size;
			kept.push({
				id: item.id,
				rect: {
					x: item.rect.x,
					y: item.rect.y,
					width: item.rect.width,
					height: item.rect.height
				},
				blob: item.blob
			});
		}
	}

	kept.reverse();
	return kept;
}

let cachedDb: IDBDatabase | null = null;
let openDbPromise: Promise<IDBDatabase | null> | null = null;

function clearCachedDb(): void {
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

function openDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') {
		return Promise.resolve(null);
	}
	if (cachedDb) {
		return Promise.resolve(cachedDb);
	}
	if (openDbPromise) {
		return openDbPromise;
	}

	openDbPromise = new Promise((resolve) => {
		try {
			const request = indexedDB.open(DB_NAME, DB_VERSION);

			request.onupgradeneeded = () => {
				const db = request.result;
				if (!db.objectStoreNames.contains(STORE_NAME)) {
					db.createObjectStore(STORE_NAME);
				}
			};

			request.onsuccess = () => {
				const db = request.result;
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
				openDbPromise = null;
				resolve(null);
			};
		} catch {
			openDbPromise = null;
			resolve(null);
		}
	});

	return openDbPromise;
}

function putEntries(
	db: IDBDatabase,
	entries: readonly (readonly [string, unknown])[]
): Promise<boolean> {
	return new Promise((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			for (const [key, value] of entries) {
				store.put(value, key);
			}
			tx.oncomplete = () => resolve(true);
			tx.onerror = () => resolve(false);
			tx.onabort = () => resolve(false);
		} catch {
			resolve(false);
		}
	});
}

function readRequest(store: IDBObjectStore, key: string): Promise<unknown> {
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

export async function loadCanvasState(): Promise<PersistedCanvasState | null> {
	const db = await openDb();
	if (!db) return null;

	try {
		const tx = db.transaction(STORE_NAME, 'readonly');
		const store = tx.objectStore(STORE_NAME);
		const [meta, camera, strokes, captures, links, images, legacyDefault] = await Promise.all([
			readRequest(store, SLICE_KEYS.meta),
			readRequest(store, SLICE_KEYS.camera),
			readRequest(store, SLICE_KEYS.strokes),
			readRequest(store, SLICE_KEYS.captures),
			readRequest(store, SLICE_KEYS.links),
			readRequest(store, SLICE_KEYS.images),
			readRequest(store, DEFAULT_KEY)
		]);

		const hasSplitKeys =
			meta !== undefined ||
			camera !== undefined ||
			strokes !== undefined ||
			captures !== undefined ||
			links !== undefined ||
			images !== undefined;

		if (!hasSplitKeys) {
			return parsePersistedCanvasState(legacyDefault);
		}

		const legacyRecord =
			typeof legacyDefault === 'object' && legacyDefault !== null
				? (legacyDefault as Record<string, unknown>)
				: null;
		const metaRecord =
			typeof meta === 'object' && meta !== null ? (meta as Record<string, unknown>) : null;

		return parsePersistedCanvasState({
			strokes: strokes !== undefined ? strokes : (legacyRecord?.strokes ?? []),
			camera: camera !== undefined ? camera : (legacyRecord?.camera ?? { x: 0, y: 0, zoom: 1 }),
			captures: captures !== undefined ? captures : (legacyRecord?.captures ?? []),
			links: links !== undefined ? links : (legacyRecord?.links ?? []),
			images: images !== undefined ? images : (legacyRecord?.images ?? []),
			updatedAt:
				metaRecord && isFiniteNumber(metaRecord.updatedAt)
					? metaRecord.updatedAt
					: legacyRecord?.updatedAt
		});
	} catch {
		return null;
	}
}

export async function saveCanvasSlices(input: SaveCanvasSlicesInput): Promise<void> {
	const hasAnySlice =
		input.camera !== undefined ||
		input.strokes !== undefined ||
		input.captures !== undefined ||
		input.links !== undefined ||
		input.images !== undefined;
	if (!hasAnySlice) return;

	const db = await openDb();
	if (!db) return;

	const entries: [string, unknown][] = [];

	if (input.camera !== undefined) {
		entries.push([
			SLICE_KEYS.camera,
			{ x: input.camera.x, y: input.camera.y, zoom: input.camera.zoom }
		]);
	}

	if (input.strokes !== undefined) {
		entries.push([
			SLICE_KEYS.strokes,
			input.strokes.map((s) => ({
				id: s.id,
				color: s.color,
				baseWidth: s.baseWidth,
				bounds: { ...s.bounds },
				points: s.points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure }))
			}))
		]);
	}

	if (input.captures !== undefined) {
		entries.push([
			SLICE_KEYS.captures,
			input.captures.map((c) => ({
				id: c.id,
				rect: { x: c.rect.x, y: c.rect.y, width: c.rect.width, height: c.rect.height },
				modelLabel: c.modelLabel,
				modelOverride: c.modelOverride ? { ...c.modelOverride } : null,
				latex: c.latex,
				comment: c.comment ?? '',
				ocrNote: c.ocrNote
			}))
		]);
	}

	if (input.links !== undefined) {
		entries.push([
			SLICE_KEYS.links,
			input.links.map((l) => ({
				id: l.id,
				fromId: l.fromId,
				toId: l.toId,
				label: l.label
			}))
		]);
	}

	let budgetedImages: PersistedCanvasImage[] | null = null;
	let imagesEntryIndex = -1;
	if (input.images !== undefined) {
		budgetedImages = applyImageStorageBudget(input.images);
		imagesEntryIndex = entries.length;
		entries.push([SLICE_KEYS.images, budgetedImages]);
	}

	entries.push([SLICE_KEYS.meta, { updatedAt: Date.now() }]);

	const saved = await putEntries(db, entries);
	if (!saved && imagesEntryIndex >= 0 && budgetedImages && budgetedImages.length > 0) {
		// Quota fallback: preserve non-image slices without image blobs
		const fallbackEntries = entries.slice();
		fallbackEntries[imagesEntryIndex] = [SLICE_KEYS.images, []];
		await putEntries(db, fallbackEntries);
	}
}

export async function saveCanvasState(
	strokes: readonly Stroke[],
	camera: Camera,
	captures: readonly PersistedCaptureGroup[] = [],
	images: readonly PersistedCanvasImage[] = [],
	links: readonly PersistedCaptureLink[] = []
): Promise<void> {
	await saveCanvasSlices({ strokes, camera, captures, images, links });
}

export async function clearCanvasState(): Promise<void> {
	const db = await openDb();
	if (!db) return;

	await new Promise<void>((resolve) => {
		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			store.delete(DEFAULT_KEY);
			for (const key of Object.values(SLICE_KEYS)) {
				store.delete(key);
			}
			tx.oncomplete = () => resolve();
			tx.onerror = () => resolve();
			tx.onabort = () => resolve();
		} catch {
			resolve();
		}
	});
}

export async function deleteCanvasDatabase(): Promise<void> {
	clearCachedDb();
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
