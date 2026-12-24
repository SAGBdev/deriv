import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import { parseModelSelectionObject } from '#lib/ocr/selection.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';

const DB_NAME = 'deriv-scratchpad';
const DB_VERSION = 1;
const STATE_STORE = 'state';
const IMAGES_STORE = 'images';
const STATE_KEY = 'current';
const SCHEMA_VERSION = 1;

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

export interface PersistedImageRef {
	id: string;
	rect: Rect;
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

export interface SaveCanvasStateInput {
	camera: Camera;
	strokes: readonly Stroke[];
	captures: readonly PersistedCaptureGroup[];
	links: readonly PersistedCaptureLink[];
	imageRefs: readonly PersistedImageRef[];
}

interface StoredWorkspaceSnapshot {
	schemaVersion: number;
	camera: Camera;
	strokes: Stroke[];
	captures: PersistedCaptureGroup[];
	links: PersistedCaptureLink[];
	imageRefs: PersistedImageRef[];
	updatedAt: number;
}

let cachedDb: IDBDatabase | null = null;
let openDbPromise: Promise<IDBDatabase | null> | null = null;
let openGeneration = 0;

function isFiniteNumber(v: unknown): v is number {
	return typeof v === 'number' && Number.isFinite(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null;
}

function isValidRect(v: unknown): v is Rect {
	return (
		isRecord(v) &&
		isFiniteNumber(v.x) &&
		isFiniteNumber(v.y) &&
		isFiniteNumber(v.width) &&
		isFiniteNumber(v.height)
	);
}

const cloneRect = (r: Rect): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });
const cloneStroke = (s: Stroke): Stroke => ({
	id: s.id,
	color: s.color,
	baseWidth: s.baseWidth,
	bounds: cloneRect(s.bounds),
	points: s.points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure }))
});
const cloneCapture = (g: PersistedCaptureGroup): PersistedCaptureGroup => ({
	id: g.id,
	rect: cloneRect(g.rect),
	modelLabel: g.modelLabel,
	modelOverride: g.modelOverride ? { ...g.modelOverride } : null,
	latex: g.latex,
	comment: g.comment ?? '',
	ocrNote: g.ocrNote
});
const cloneLink = (l: PersistedCaptureLink): PersistedCaptureLink => ({
	id: l.id,
	fromId: l.fromId,
	toId: l.toId,
	label: l.label
});

function parseSnapshot(value: unknown): StoredWorkspaceSnapshot | null {
	if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION) return null;
	const { camera, strokes, captures, links, imageRefs, updatedAt } = value;
	if (
		!isRecord(camera) ||
		!isFiniteNumber(camera.x) ||
		!isFiniteNumber(camera.y) ||
		!isFiniteNumber(camera.zoom) ||
		camera.zoom <= 0 ||
		!Array.isArray(strokes) ||
		!Array.isArray(captures) ||
		!Array.isArray(links) ||
		!Array.isArray(imageRefs)
	) {
		return null;
	}

	const validStrokes: Stroke[] = [];
	for (const s of strokes) {
		if (
			!isRecord(s) ||
			typeof s.id !== 'string' ||
			typeof s.color !== 'string' ||
			!isFiniteNumber(s.baseWidth) ||
			!isValidRect(s.bounds) ||
			!Array.isArray(s.points) ||
			!s.points.every(
				(p) =>
					isRecord(p) && isFiniteNumber(p.x) && isFiniteNumber(p.y) && isFiniteNumber(p.pressure)
			)
		) {
			return null;
		}
		validStrokes.push(cloneStroke(s as unknown as Stroke));
	}

	const validCaptures: PersistedCaptureGroup[] = [];
	for (const c of captures) {
		if (
			!isRecord(c) ||
			typeof c.id !== 'string' ||
			!isValidRect(c.rect) ||
			typeof c.modelLabel !== 'string' ||
			typeof c.latex !== 'string'
		) {
			return null;
		}
		validCaptures.push({
			id: c.id,
			rect: cloneRect(c.rect),
			modelLabel: c.modelLabel,
			modelOverride: parseModelSelectionObject(c.modelOverride),
			latex: c.latex,
			comment: typeof c.comment === 'string' ? c.comment : '',
			ocrNote: typeof c.ocrNote === 'string' ? c.ocrNote : null
		});
	}

	const validLinks: PersistedCaptureLink[] = [];
	for (const l of links) {
		if (
			!isRecord(l) ||
			typeof l.id !== 'string' ||
			typeof l.fromId !== 'string' ||
			typeof l.toId !== 'string' ||
			l.fromId === l.toId
		) {
			return null;
		}
		validLinks.push({
			id: l.id,
			fromId: l.fromId,
			toId: l.toId,
			label: typeof l.label === 'string' ? l.label : ''
		});
	}

	const validRefs: PersistedImageRef[] = [];
	for (const r of imageRefs) {
		if (!isRecord(r) || typeof r.id !== 'string' || !isValidRect(r.rect)) return null;
		validRefs.push({ id: r.id, rect: cloneRect(r.rect) });
	}

	return {
		schemaVersion: SCHEMA_VERSION,
		camera: { x: camera.x, y: camera.y, zoom: camera.zoom },
		strokes: validStrokes,
		captures: validCaptures,
		links: validLinks,
		imageRefs: validRefs,
		updatedAt: isFiniteNumber(updatedAt) ? updatedAt : Date.now()
	};
}

function closeQuietly(db: IDBDatabase): void {
	try {
		db.close();
	} catch {
		// Ignore close errors
	}
}

function clearCachedDb(): void {
	openGeneration += 1;
	if (cachedDb) {
		closeQuietly(cachedDb);
		cachedDb = null;
	}
	openDbPromise = null;
}

function openDb(): Promise<IDBDatabase | null> {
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
					void deleteCanvasDatabase();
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

function readReq(store: IDBObjectStore, key: IDBValidKey): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const req = store.get(key);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
	});
}

function readAllReq(store: IDBObjectStore): Promise<unknown[]> {
	return new Promise((resolve, reject) => {
		const req = store.getAll();
		req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB readAll failed'));
	});
}

function runWriteTx(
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

export async function loadCanvasState(): Promise<PersistedCanvasState | null> {
	const db = await openDb();
	if (!db) return null;

	try {
		const raw = await readReq(
			db.transaction(STATE_STORE, 'readonly').objectStore(STATE_STORE),
			STATE_KEY
		);
		if (raw === undefined) return null;

		const snapshot = parseSnapshot(raw);
		if (!snapshot) {
			await clearCanvasState();
			return null;
		}

		const images: PersistedCanvasImage[] = [];
		if (snapshot.imageRefs.length > 0) {
			const imgStore = db.transaction(IMAGES_STORE, 'readonly').objectStore(IMAGES_STORE);
			const blobs = await Promise.all(snapshot.imageRefs.map((ref) => readReq(imgStore, ref.id)));
			for (let i = 0; i < snapshot.imageRefs.length; i++) {
				const blob = blobs[i];
				if (typeof Blob !== 'undefined' && blob instanceof Blob && blob.size > 0) {
					images.push({ id: snapshot.imageRefs[i].id, rect: snapshot.imageRefs[i].rect, blob });
				}
			}
		}

		return {
			camera: snapshot.camera,
			strokes: snapshot.strokes,
			captures: snapshot.captures,
			links: snapshot.links,
			images,
			updatedAt: snapshot.updatedAt
		};
	} catch {
		await clearCanvasState();
		return null;
	}
}

export async function saveCanvasState(snapshot: SaveCanvasStateInput): Promise<void> {
	const db = await openDb();
	if (!db) return;

	const record: StoredWorkspaceSnapshot = {
		schemaVersion: SCHEMA_VERSION,
		camera: { x: snapshot.camera.x, y: snapshot.camera.y, zoom: snapshot.camera.zoom },
		strokes: snapshot.strokes.map(cloneStroke),
		captures: snapshot.captures.map(cloneCapture),
		links: snapshot.links.map(cloneLink),
		imageRefs: snapshot.imageRefs.map((ref) => ({ id: ref.id, rect: cloneRect(ref.rect) })),
		updatedAt: Date.now()
	};
	await runWriteTx(db, STATE_STORE, (tx) => tx.objectStore(STATE_STORE).put(record, STATE_KEY));
}

export async function saveCanvasImage(id: string, blob: Blob): Promise<boolean> {
	if (
		!id ||
		typeof Blob === 'undefined' ||
		!(blob instanceof Blob) ||
		blob.size <= 0 ||
		blob.size > MAX_PERSISTED_SCREENSHOT_BYTES
	) {
		return false;
	}
	const db = await openDb();
	if (!db) return false;

	try {
		const readStore = db.transaction(IMAGES_STORE, 'readonly').objectStore(IMAGES_STORE);
		const [allEntries, existing] = await Promise.all([
			readAllReq(readStore),
			readReq(readStore, id)
		]);
		let totalBytes = 0;
		for (const entry of allEntries) {
			if (entry instanceof Blob) totalBytes += entry.size;
		}
		const existingBytes = existing instanceof Blob ? existing.size : 0;
		if (totalBytes - existingBytes + blob.size > MAX_PERSISTED_SCREENSHOT_BYTES) return false;
	} catch {
		return false;
	}
	return runWriteTx(db, IMAGES_STORE, (tx) => tx.objectStore(IMAGES_STORE).put(blob, id));
}

export async function deleteCanvasImage(id: string): Promise<void> {
	if (!id) return;
	const db = await openDb();
	if (db) await runWriteTx(db, IMAGES_STORE, (tx) => tx.objectStore(IMAGES_STORE).delete(id));
}

export async function clearCanvasState(): Promise<void> {
	const db = await openDb();
	if (!db) return;
	await runWriteTx(db, [STATE_STORE, IMAGES_STORE], (tx) => {
		tx.objectStore(STATE_STORE).clear();
		tx.objectStore(IMAGES_STORE).clear();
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
