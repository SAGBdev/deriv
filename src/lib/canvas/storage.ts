import type { OcrModelSelection } from '#lib/ocr/types.ts';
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
	captures: readonly PersistedCaptureGroup[] = [],
	images: readonly PersistedCanvasImage[] = [],
	links: readonly PersistedCaptureLink[] = []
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
	const serializedCaptures: PersistedCaptureGroup[] = captures.map((c) => ({
		id: c.id,
		rect: { x: c.rect.x, y: c.rect.y, width: c.rect.width, height: c.rect.height },
		modelLabel: c.modelLabel,
		latex: c.latex,
		comment: c.comment ?? '',
		ocrNote: c.ocrNote
	}));
	const serializedLinks: PersistedCaptureLink[] = links.map((l) => ({
		id: l.id,
		fromId: l.fromId,
		toId: l.toId,
		label: l.label
	}));
	const budgetedImages = applyImageStorageBudget(images);

	const payload: PersistedCanvasState = {
		strokes: serializedStrokes,
		camera: serializedCamera,
		captures: serializedCaptures,
		links: serializedLinks,
		images: budgetedImages,
		updatedAt: Date.now()
	};

	try {
		const saved = await putPayload(db, payload);
		if (!saved && budgetedImages.length > 0) {
			// Quota fallback: preserve strokes and LaTeX metadata without image blobs
			await putPayload(db, {
				...payload,
				images: []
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
