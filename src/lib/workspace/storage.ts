import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import { parseModelSelectionObject } from '#lib/ocr/selection.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';

const DB_NAME = 'deriv-scratchpad';
const DB_VERSION = 1;
const STATE_STORE = 'state';
const IMAGES_STORE = 'images';
const LEGACY_STATE_KEY = 'current';
const META_KEY = 'meta';
const STROKES_KEY = 'strokes';
const IMAGE_SIZES_KEY = 'imageSizes';
const SCHEMA_VERSION = 1;

export const MAX_PERSISTED_SCREENSHOT_BYTES = 10 * 1024 * 1024;

export interface CanvasImageWriteEntry {
	id: string;
	blob: Blob;
}

export interface PersistedCaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	modelOverride?: OcrModelSelection | null;
	latex: string;
	ocrNote: string | null;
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
	images: PersistedCanvasImage[];
	updatedAt: number;
	loadedFromLegacy?: boolean;
}

export interface SaveCanvasStateInput {
	camera: Camera;
	strokes: readonly Stroke[];
	captures: readonly PersistedCaptureGroup[];
	imageRefs: readonly PersistedImageRef[];
}

export interface SaveCanvasStateOptions {
	strokesDirty?: boolean;
}

interface StoredWorkspaceMeta {
	schemaVersion: number;
	camera: Camera;
	captures: PersistedCaptureGroup[];
	imageRefs: PersistedImageRef[];
	updatedAt: number;
}

interface StoredWorkspaceStrokes {
	schemaVersion: number;
	strokes: Stroke[];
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
const cloneCapture = (g: PersistedCaptureGroup): PersistedCaptureGroup => ({
	id: g.id,
	rect: cloneRect(g.rect),
	modelLabel: g.modelLabel,
	modelOverride: g.modelOverride ? { ...g.modelOverride } : null,
	latex: g.latex,
	ocrNote: g.ocrNote
});

function parseStrokesArray(strokes: unknown): Stroke[] | null {
	if (!Array.isArray(strokes)) return null;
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
	}
	return strokes as Stroke[];
}

function parseMeta(value: unknown): StoredWorkspaceMeta | null {
	if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION) return null;
	const { camera, captures, imageRefs, updatedAt } = value;
	if (
		!isRecord(camera) ||
		!isFiniteNumber(camera.x) ||
		!isFiniteNumber(camera.y) ||
		!isFiniteNumber(camera.zoom) ||
		camera.zoom <= 0 ||
		!Array.isArray(captures) ||
		!Array.isArray(imageRefs)
	) {
		return null;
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
			ocrNote: typeof c.ocrNote === 'string' ? c.ocrNote : null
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
		captures: validCaptures,
		imageRefs: validRefs,
		updatedAt: isFiniteNumber(updatedAt) ? updatedAt : Date.now()
	};
}

function parseStrokesRecord(value: unknown): Stroke[] | null {
	if (value === undefined) return [];
	if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION) return null;
	return parseStrokesArray(value.strokes);
}

function parseLegacySnapshot(value: unknown): (StoredWorkspaceMeta & { strokes: Stroke[] }) | null {
	const meta = parseMeta(value);
	if (!meta || !isRecord(value)) return null;
	const strokes = parseStrokesArray(value.strokes);
	if (!strokes) return null;
	return { ...meta, strokes };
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

function readReq(store: IDBObjectStore, key: IDBValidKey): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const req = store.get(key);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
	});
}

function readAllKeysReq(store: IDBObjectStore): Promise<IDBValidKey[]> {
	return new Promise((resolve, reject) => {
		const req = store.getAllKeys();
		req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB getAllKeys failed'));
	});
}

function parseImageSizes(value: unknown): Record<string, number> | null {
	if (!isRecord(value) || Array.isArray(value)) return null;
	const sizes: Record<string, number> = {};
	for (const [key, size] of Object.entries(value)) {
		if (!isFiniteNumber(size) || size < 0) return null;
		sizes[key] = size;
	}
	return sizes;
}

function sumImageSizes(sizes: Readonly<Record<string, number>>): number {
	let total = 0;
	for (const size of Object.values(sizes)) {
		total += size;
	}
	return total;
}

function sameImageSizes(
	a: Readonly<Record<string, number>>,
	b: Readonly<Record<string, number>>
): boolean {
	const aKeys = Object.keys(a);
	const bKeys = Object.keys(b);
	if (aKeys.length !== bKeys.length) return false;
	for (const key of aKeys) {
		if (a[key] !== b[key]) return false;
	}
	return true;
}

function hydrateImageSizesFromStore(
	store: IDBObjectStore,
	onReady: (sizes: Record<string, number>) => void,
	onError: () => void
): void {
	const keysReq = store.getAllKeys();
	keysReq.onerror = () => onError();
	keysReq.onsuccess = () => {
		const valuesReq = store.getAll();
		valuesReq.onerror = () => onError();
		valuesReq.onsuccess = () => {
			const keys: unknown[] = Array.isArray(keysReq.result) ? keysReq.result : [];
			const values: unknown[] = Array.isArray(valuesReq.result) ? valuesReq.result : [];
			const hydrated: Record<string, number> = {};
			const len = Math.min(keys.length, values.length);
			for (let i = 0; i < len; i++) {
				const key = keys[i];
				const value = values[i];
				if (typeof key === 'string' && typeof Blob !== 'undefined' && value instanceof Blob) {
					hydrated[key] = value.size;
				}
			}
			onReady(hydrated);
		};
	};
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
		const stateReadStore = db.transaction(STATE_STORE, 'readonly').objectStore(STATE_STORE);
		const [rawMeta, rawStrokes, rawLegacy, rawSizes] = await Promise.all([
			readReq(stateReadStore, META_KEY),
			readReq(stateReadStore, STROKES_KEY),
			readReq(stateReadStore, LEGACY_STATE_KEY),
			readReq(stateReadStore, IMAGE_SIZES_KEY)
		]);

		let snapshot: (StoredWorkspaceMeta & { strokes: Stroke[] }) | null = null;
		let loadedFromLegacy = false;
		if (rawMeta !== undefined) {
			const meta = parseMeta(rawMeta);
			const strokes = parseStrokesRecord(rawStrokes);
			if (!meta || !strokes) {
				await clearCanvasState();
				return null;
			}
			snapshot = { ...meta, strokes };
			loadedFromLegacy = rawStrokes === undefined;
		} else if (rawLegacy !== undefined) {
			snapshot = parseLegacySnapshot(rawLegacy);
			if (!snapshot) {
				await clearCanvasState();
				return null;
			}
			loadedFromLegacy = true;
		} else {
			return null;
		}

		const images: PersistedCanvasImage[] = [];
		const referencedIds = new Set(snapshot.imageRefs.map((ref) => ref.id));
		const liveSizes: Record<string, number> = {};
		const imgReadStore = db.transaction(IMAGES_STORE, 'readonly').objectStore(IMAGES_STORE);

		const [storedKeys, blobs] = await Promise.all([
			readAllKeysReq(imgReadStore),
			snapshot.imageRefs.length > 0
				? Promise.all(snapshot.imageRefs.map((ref) => readReq(imgReadStore, ref.id)))
				: Promise.resolve<unknown[]>([])
		]);

		for (let i = 0; i < snapshot.imageRefs.length; i++) {
			const blob = blobs[i];
			const ref = snapshot.imageRefs[i];
			if (typeof Blob !== 'undefined' && blob instanceof Blob && blob.size > 0) {
				images.push({ id: ref.id, rect: ref.rect, blob });
				liveSizes[ref.id] = blob.size;
			}
		}

		const orphanKeys = storedKeys.filter(
			(key): key is string => typeof key === 'string' && !referencedIds.has(key)
		);
		const parsedSizes = parseImageSizes(rawSizes);
		const needsSizeReconcile = parsedSizes === null || !sameImageSizes(parsedSizes, liveSizes);
		if (orphanKeys.length > 0 || needsSizeReconcile) {
			await runWriteTx(db, [STATE_STORE, IMAGES_STORE], (tx) => {
				const imgWriteStore = tx.objectStore(IMAGES_STORE);
				for (const orphanKey of orphanKeys) {
					imgWriteStore.delete(orphanKey);
				}
				tx.objectStore(STATE_STORE).put(liveSizes, IMAGE_SIZES_KEY);
			});
		}

		return {
			camera: snapshot.camera,
			strokes: snapshot.strokes,
			captures: snapshot.captures,
			images,
			updatedAt: snapshot.updatedAt,
			...(loadedFromLegacy ? { loadedFromLegacy: true } : {})
		};
	} catch {
		await clearCanvasState();
		return null;
	}
}

export async function saveCanvasState(
	snapshot: SaveCanvasStateInput,
	options?: SaveCanvasStateOptions
): Promise<boolean> {
	const db = await openDb();
	if (!db) return false;

	const strokesDirty = options?.strokesDirty ?? true;
	const metaRecord: StoredWorkspaceMeta = {
		schemaVersion: SCHEMA_VERSION,
		camera: { x: snapshot.camera.x, y: snapshot.camera.y, zoom: snapshot.camera.zoom },
		captures: snapshot.captures.map(cloneCapture),
		imageRefs: snapshot.imageRefs.map((ref) => ({ id: ref.id, rect: cloneRect(ref.rect) })),
		updatedAt: Date.now()
	};
	const strokesRecord: StoredWorkspaceStrokes | null = strokesDirty
		? {
				schemaVersion: SCHEMA_VERSION,
				strokes: snapshot.strokes as Stroke[]
			}
		: null;

	return runWriteTx(db, STATE_STORE, (tx) => {
		const stateStore = tx.objectStore(STATE_STORE);
		stateStore.put(metaRecord, META_KEY);
		if (strokesRecord !== null) {
			stateStore.put(strokesRecord, STROKES_KEY);
			stateStore.delete(LEGACY_STATE_KEY);
		}
	});
}

export async function saveCanvasImages(
	entries: readonly CanvasImageWriteEntry[]
): Promise<string[]> {
	if (entries.length === 0 || typeof Blob === 'undefined') return [];

	const deduped = new Map<string, Blob>();
	for (const entry of entries) {
		if (
			!entry.id ||
			!(entry.blob instanceof Blob) ||
			entry.blob.size <= 0 ||
			entry.blob.size > MAX_PERSISTED_SCREENSHOT_BYTES
		) {
			continue;
		}
		deduped.set(entry.id, entry.blob);
	}
	if (deduped.size === 0) return [];

	const db = await openDb();
	if (!db) return [];

	return new Promise<string[]>((resolve) => {
		const savedIds: string[] = [];
		try {
			const tx = db.transaction([STATE_STORE, IMAGES_STORE], 'readwrite');
			const stateStore = tx.objectStore(STATE_STORE);
			const imgStore = tx.objectStore(IMAGES_STORE);

			const applyBatch = (sizes: Record<string, number>, hydrated: boolean) => {
				let totalBytes = sumImageSizes(sizes);
				let dirty = hydrated;
				for (const [id, blob] of deduped) {
					const existingBytes = sizes[id] ?? 0;
					if (totalBytes - existingBytes + blob.size > MAX_PERSISTED_SCREENSHOT_BYTES) {
						continue;
					}
					totalBytes = totalBytes - existingBytes + blob.size;
					sizes[id] = blob.size;
					imgStore.put(blob, id);
					savedIds.push(id);
					dirty = true;
				}
				if (dirty) {
					stateStore.put(sizes, IMAGE_SIZES_KEY);
				}
			};

			const sizesReq = stateStore.get(IMAGE_SIZES_KEY);
			sizesReq.onerror = () => {
				try {
					tx.abort();
				} catch {
					// Ignore abort errors
				}
			};
			sizesReq.onsuccess = () => {
				const parsed = parseImageSizes(sizesReq.result);
				if (parsed !== null) {
					applyBatch(parsed, false);
				} else {
					hydrateImageSizesFromStore(
						imgStore,
						(hydrated) => applyBatch(hydrated, true),
						() => {
							try {
								tx.abort();
							} catch {
								// Ignore abort errors
							}
						}
					);
				}
			};

			tx.oncomplete = () => resolve(savedIds);
			tx.onerror = () => resolve([]);
			tx.onabort = () => resolve([]);
		} catch {
			resolve([]);
		}
	});
}

export async function saveCanvasImage(id: string, blob: Blob): Promise<boolean> {
	const saved = await saveCanvasImages([{ id, blob }]);
	return saved.includes(id);
}

export async function deleteCanvasImages(ids: readonly string[]): Promise<void> {
	const uniqueIds = [...new Set(ids.filter(Boolean))];
	if (uniqueIds.length === 0) return;
	const db = await openDb();
	if (!db) return;

	await runWriteTx(db, [STATE_STORE, IMAGES_STORE], (tx) => {
		const stateStore = tx.objectStore(STATE_STORE);
		const imgStore = tx.objectStore(IMAGES_STORE);
		for (const id of uniqueIds) {
			imgStore.delete(id);
		}
		const sizesReq = stateStore.get(IMAGE_SIZES_KEY);
		sizesReq.onsuccess = () => {
			const parsed = parseImageSizes(sizesReq.result);
			if (parsed === null) return;
			let changed = false;
			for (const id of uniqueIds) {
				if (id in parsed) {
					delete parsed[id];
					changed = true;
				}
			}
			if (changed) {
				stateStore.put(parsed, IMAGE_SIZES_KEY);
			}
		};
	});
}

export async function deleteCanvasImage(id: string): Promise<void> {
	await deleteCanvasImages([id]);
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
