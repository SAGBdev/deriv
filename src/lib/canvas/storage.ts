import type { OcrModelSelection } from '#lib/ocr/types.ts';
import type { Camera, Rect, Stroke } from './types';

const DB_NAME = 'deriv-v1';
const DB_VERSION = 2;
const STORE_NAME = 'scratchpad';
const STROKES_STORE = 'strokes';
const IMAGES_STORE = 'images';
const DEFAULT_KEY = 'default';
const SCHEMA_VERSION = 2;

export type StorageSlice = 'camera' | 'strokes' | 'captures' | 'links' | 'images';

const SLICE_KEYS = {
	camera: 'camera',
	strokes: 'strokes',
	captures: 'captures',
	links: 'links',
	images: 'images',
	strokeOrder: 'strokeOrder',
	imageOrder: 'imageOrder',
	imageSizes: 'imageSizes',
	meta: 'meta'
} as const;

export interface StrokeDeltaInput {
	put: readonly Stroke[];
	deleteIds: readonly string[];
	order: readonly string[];
}

export interface ImageDeltaInput {
	put: readonly PersistedCanvasImage[];
	deleteIds: readonly string[];
	order: readonly string[];
	sizesById?: Readonly<Record<string, number>>;
}

export interface SaveCanvasSlicesInput {
	camera?: Camera;
	strokes?: readonly Stroke[];
	strokeDelta?: StrokeDeltaInput;
	captures?: readonly PersistedCaptureGroup[];
	links?: readonly PersistedCaptureLink[];
	images?: readonly PersistedCanvasImage[];
	imageDelta?: ImageDeltaInput;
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

function serializeStrokeRecord(s: Stroke): Stroke {
	return {
		id: s.id,
		color: s.color,
		baseWidth: s.baseWidth,
		bounds: {
			x: s.bounds.x,
			y: s.bounds.y,
			width: s.bounds.width,
			height: s.bounds.height
		},
		points: s.points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure }))
	};
}

function serializeImageRecord(img: PersistedCanvasImage): PersistedCanvasImage {
	return {
		id: img.id,
		rect: {
			x: img.rect.x,
			y: img.rect.y,
			width: img.rect.width,
			height: img.rect.height
		},
		blob: img.blob
	};
}

function serializeCaptureRecord(c: PersistedCaptureGroup): PersistedCaptureGroup {
	return {
		id: c.id,
		rect: { x: c.rect.x, y: c.rect.y, width: c.rect.width, height: c.rect.height },
		modelLabel: c.modelLabel,
		modelOverride: c.modelOverride ? { ...c.modelOverride } : null,
		latex: c.latex,
		comment: c.comment ?? '',
		ocrNote: c.ocrNote
	};
}

function serializeLinkRecord(l: PersistedCaptureLink): PersistedCaptureLink {
	return {
		id: l.id,
		fromId: l.fromId,
		toId: l.toId,
		label: l.label
	};
}

function orderByIds<T extends { id: string }>(items: readonly T[], order: unknown): T[] {
	const byId = new Map<string, T>();
	for (const item of items) {
		byId.set(item.id, item);
	}
	const ordered: T[] = [];
	if (Array.isArray(order)) {
		for (const id of order) {
			if (typeof id === 'string') {
				const found = byId.get(id);
				if (found) {
					ordered.push(found);
					byId.delete(id);
				}
			}
		}
	}
	for (const remaining of byId.values()) {
		ordered.push(remaining);
	}
	return ordered;
}

function parseImageSizes(value: unknown): Record<string, number> {
	if (typeof value !== 'object' || value === null) return {};
	const record = value as Record<string, unknown>;
	const sizes: Record<string, number> = {};
	for (const [id, size] of Object.entries(record)) {
		if (isFiniteNumber(size) && size >= 0) {
			sizes[id] = size;
		}
	}
	return sizes;
}

let cachedDb: IDBDatabase | null = null;
let openDbPromise: Promise<IDBDatabase | null> | null = null;
let migratedDbs = new WeakSet<IDBDatabase>();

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
	migratedDbs = new WeakSet<IDBDatabase>();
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
				if (!db.objectStoreNames.contains(STROKES_STORE)) {
					db.createObjectStore(STROKES_STORE, { keyPath: 'id' });
				}
				if (!db.objectStoreNames.contains(IMAGES_STORE)) {
					db.createObjectStore(IMAGES_STORE, { keyPath: 'id' });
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

function readAllRequest(store: IDBObjectStore): Promise<unknown[]> {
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

function isV2Meta(meta: unknown): boolean {
	return (
		typeof meta === 'object' &&
		meta !== null &&
		(meta as Record<string, unknown>).schemaVersion === SCHEMA_VERSION
	);
}

/**
 * One-time migration from legacy monolithic `default` record and v1 slice arrays (`strokes`, `images`)
 * into v2 per-entity object stores + ordered ID lists, deleting legacy keys afterward.
 */
async function migrateLegacyDataIfNeeded(db: IDBDatabase): Promise<void> {
	if (migratedDbs.has(db)) return;

	try {
		const checkTx = db.transaction(STORE_NAME, 'readonly');
		const checkStore = checkTx.objectStore(STORE_NAME);
		const meta = await readRequest(checkStore, SLICE_KEYS.meta);
		if (isV2Meta(meta)) {
			migratedDbs.add(db);
			return;
		}

		const [camera, legacyStrokes, captures, links, legacyImages, legacyDefault] = await Promise.all(
			[
				readRequest(checkStore, SLICE_KEYS.camera),
				readRequest(checkStore, SLICE_KEYS.strokes),
				readRequest(checkStore, SLICE_KEYS.captures),
				readRequest(checkStore, SLICE_KEYS.links),
				readRequest(checkStore, SLICE_KEYS.images),
				readRequest(checkStore, DEFAULT_KEY)
			]
		);

		const hasLegacyData =
			legacyDefault !== undefined ||
			legacyStrokes !== undefined ||
			legacyImages !== undefined ||
			camera !== undefined ||
			captures !== undefined ||
			links !== undefined ||
			meta !== undefined;

		if (!hasLegacyData) {
			migratedDbs.add(db);
			return;
		}

		const legacyRecord =
			typeof legacyDefault === 'object' && legacyDefault !== null
				? (legacyDefault as Record<string, unknown>)
				: null;
		const metaRecord =
			typeof meta === 'object' && meta !== null ? (meta as Record<string, unknown>) : null;

		const parsed = parsePersistedCanvasState({
			strokes: legacyStrokes !== undefined ? legacyStrokes : (legacyRecord?.strokes ?? []),
			camera: camera !== undefined ? camera : (legacyRecord?.camera ?? { x: 0, y: 0, zoom: 1 }),
			captures: captures !== undefined ? captures : (legacyRecord?.captures ?? []),
			links: links !== undefined ? links : (legacyRecord?.links ?? []),
			images: legacyImages !== undefined ? legacyImages : (legacyRecord?.images ?? []),
			updatedAt:
				metaRecord && isFiniteNumber(metaRecord.updatedAt)
					? metaRecord.updatedAt
					: legacyRecord?.updatedAt
		});

		const budgetedImages = parsed ? applyImageStorageBudget(parsed.images) : [];
		const imageSizes: Record<string, number> = {};
		for (const img of budgetedImages) {
			imageSizes[img.id] = img.blob.size;
		}

		await new Promise<void>((resolve) => {
			try {
				const tx = db.transaction([STORE_NAME, STROKES_STORE, IMAGES_STORE], 'readwrite');
				const mainStore = tx.objectStore(STORE_NAME);
				const strokesStore = tx.objectStore(STROKES_STORE);
				const imagesStore = tx.objectStore(IMAGES_STORE);

				if (parsed) {
					mainStore.put(
						{ x: parsed.camera.x, y: parsed.camera.y, zoom: parsed.camera.zoom },
						SLICE_KEYS.camera
					);
					mainStore.put(parsed.captures.map(serializeCaptureRecord), SLICE_KEYS.captures);
					mainStore.put(parsed.links.map(serializeLinkRecord), SLICE_KEYS.links);
					mainStore.put(
						parsed.strokes.map((s) => s.id),
						SLICE_KEYS.strokeOrder
					);
					mainStore.put(
						budgetedImages.map((img) => img.id),
						SLICE_KEYS.imageOrder
					);
					mainStore.put(imageSizes, SLICE_KEYS.imageSizes);

					for (const stroke of parsed.strokes) {
						strokesStore.put(serializeStrokeRecord(stroke));
					}
					for (const img of budgetedImages) {
						imagesStore.put(serializeImageRecord(img));
					}
					mainStore.put(
						{ updatedAt: parsed.updatedAt, schemaVersion: SCHEMA_VERSION },
						SLICE_KEYS.meta
					);
				}

				mainStore.delete(DEFAULT_KEY);
				mainStore.delete(SLICE_KEYS.strokes);
				mainStore.delete(SLICE_KEYS.images);

				tx.oncomplete = () => resolve();
				tx.onerror = () => resolve();
				tx.onabort = () => resolve();
			} catch {
				resolve();
			}
		});

		migratedDbs.add(db);
	} catch {
		// Ignore migration read errors
	}
}

export async function loadCanvasState(): Promise<PersistedCanvasState | null> {
	const db = await openDb();
	if (!db) return null;

	await migrateLegacyDataIfNeeded(db);

	try {
		const tx = db.transaction([STORE_NAME, STROKES_STORE, IMAGES_STORE], 'readonly');
		const mainStore = tx.objectStore(STORE_NAME);
		const strokesStore = tx.objectStore(STROKES_STORE);
		const imagesStore = tx.objectStore(IMAGES_STORE);

		const [meta, camera, captures, links, strokeOrder, imageOrder, rawStrokes, rawImages] =
			await Promise.all([
				readRequest(mainStore, SLICE_KEYS.meta),
				readRequest(mainStore, SLICE_KEYS.camera),
				readRequest(mainStore, SLICE_KEYS.captures),
				readRequest(mainStore, SLICE_KEYS.links),
				readRequest(mainStore, SLICE_KEYS.strokeOrder),
				readRequest(mainStore, SLICE_KEYS.imageOrder),
				readAllRequest(strokesStore),
				readAllRequest(imagesStore)
			]);

		const hasV2Data =
			meta !== undefined ||
			camera !== undefined ||
			captures !== undefined ||
			links !== undefined ||
			strokeOrder !== undefined ||
			imageOrder !== undefined ||
			rawStrokes.length > 0 ||
			rawImages.length > 0;

		if (!hasV2Data) {
			return null;
		}

		const validStrokes = rawStrokes.filter(isValidStroke);
		const orderedStrokes = orderByIds(validStrokes, strokeOrder);

		const parsedImages: PersistedCanvasImage[] = [];
		for (const entry of rawImages) {
			const parsed = parsePersistedImage(entry);
			if (parsed) parsedImages.push(parsed);
		}
		const orderedImages = orderByIds(parsedImages, imageOrder);

		const metaRecord =
			typeof meta === 'object' && meta !== null ? (meta as Record<string, unknown>) : null;

		return parsePersistedCanvasState({
			strokes: orderedStrokes,
			camera: camera !== undefined ? camera : { x: 0, y: 0, zoom: 1 },
			captures: captures !== undefined ? captures : [],
			links: links !== undefined ? links : [],
			images: orderedImages,
			updatedAt:
				metaRecord && isFiniteNumber(metaRecord.updatedAt) ? metaRecord.updatedAt : Date.now()
		});
	} catch {
		return null;
	}
}

interface ResolvedImagePlan {
	clearStore: boolean;
	put: PersistedCanvasImage[];
	deleteIds: string[];
	order: string[];
	sizes: Record<string, number>;
}

async function resolveImagePlan(
	db: IDBDatabase,
	input: SaveCanvasSlicesInput
): Promise<ResolvedImagePlan | null> {
	if (input.images !== undefined) {
		const budgeted = applyImageStorageBudget(input.images);
		const sizes: Record<string, number> = {};
		for (const img of budgeted) {
			sizes[img.id] = img.blob.size;
		}
		return {
			clearStore: true,
			put: budgeted.map(serializeImageRecord),
			deleteIds: [],
			order: budgeted.map((img) => img.id),
			sizes
		};
	}

	if (input.imageDelta !== undefined) {
		const { put, deleteIds, order, sizesById } = input.imageDelta;
		let knownSizes: Record<string, number>;
		if (!sizesById) {
			try {
				const tx = db.transaction(STORE_NAME, 'readonly');
				const rawSizes = await readRequest(tx.objectStore(STORE_NAME), SLICE_KEYS.imageSizes);
				knownSizes = parseImageSizes(rawSizes);
			} catch {
				knownSizes = {};
			}
		} else {
			knownSizes = { ...sizesById };
		}

		const putById = new Map<string, PersistedCanvasImage>();
		for (const img of put) {
			putById.set(img.id, serializeImageRecord(img));
			knownSizes[img.id] = img.blob.size;
		}

		// Enforce strict 10 MB total byte cap across ordered images (newest kept first)
		let usedBytes = 0;
		const keptOrder: string[] = [];
		const keptSet = new Set<string>();
		const evictedIds: string[] = [];
		for (let i = order.length - 1; i >= 0; i--) {
			const id = order[i];
			const size = knownSizes[id] ?? 0;
			if (size > 0 && usedBytes + size <= MAX_PERSISTED_SCREENSHOT_BYTES) {
				usedBytes += size;
				keptOrder.push(id);
				keptSet.add(id);
			} else {
				evictedIds.push(id);
			}
		}
		keptOrder.reverse();

		const keptSizes: Record<string, number> = {};
		for (const id of keptOrder) {
			keptSizes[id] = knownSizes[id] ?? 0;
		}

		const filteredPut: PersistedCanvasImage[] = [];
		for (const [id, img] of putById) {
			if (keptSet.has(id)) {
				filteredPut.push(img);
			}
		}

		const allDeleteIds = new Set<string>(deleteIds);
		for (const id of evictedIds) {
			allDeleteIds.add(id);
		}

		return {
			clearStore: false,
			put: filteredPut,
			deleteIds: [...allDeleteIds],
			order: keptOrder,
			sizes: keptSizes
		};
	}

	return null;
}

interface TransactionWritePlan {
	mainEntries: readonly (readonly [string, unknown])[];
	clearStrokesStore: boolean;
	putStrokes: readonly Stroke[];
	deleteStrokeIds: readonly string[];
	clearImagesStore: boolean;
	putImages: readonly PersistedCanvasImage[];
	deleteImageIds: readonly string[];
}

function executeWritePlan(db: IDBDatabase, plan: TransactionWritePlan): Promise<boolean> {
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

export async function saveCanvasSlices(input: SaveCanvasSlicesInput): Promise<void> {
	const hasAnySlice =
		input.camera !== undefined ||
		input.strokes !== undefined ||
		input.strokeDelta !== undefined ||
		input.captures !== undefined ||
		input.links !== undefined ||
		input.images !== undefined ||
		input.imageDelta !== undefined;
	if (!hasAnySlice) return;

	const db = await openDb();
	if (!db) return;

	await migrateLegacyDataIfNeeded(db);

	const mainEntries: [string, unknown][] = [];

	if (input.camera !== undefined) {
		mainEntries.push([
			SLICE_KEYS.camera,
			{ x: input.camera.x, y: input.camera.y, zoom: input.camera.zoom }
		]);
	}

	let clearStrokesStore = false;
	let putStrokes: Stroke[] = [];
	let deleteStrokeIds: string[] = [];

	if (input.strokes !== undefined) {
		clearStrokesStore = true;
		putStrokes = input.strokes.map(serializeStrokeRecord);
		mainEntries.push([SLICE_KEYS.strokeOrder, input.strokes.map((s) => s.id)]);
	} else if (input.strokeDelta !== undefined) {
		putStrokes = input.strokeDelta.put.map(serializeStrokeRecord);
		deleteStrokeIds = [...input.strokeDelta.deleteIds];
		mainEntries.push([SLICE_KEYS.strokeOrder, [...input.strokeDelta.order]]);
	}

	if (input.captures !== undefined) {
		mainEntries.push([SLICE_KEYS.captures, input.captures.map(serializeCaptureRecord)]);
	}

	if (input.links !== undefined) {
		mainEntries.push([SLICE_KEYS.links, input.links.map(serializeLinkRecord)]);
	}

	const imagePlan = await resolveImagePlan(db, input);
	let imageOrderIndex = -1;
	let imageSizesIndex = -1;
	if (imagePlan) {
		imageOrderIndex = mainEntries.length;
		mainEntries.push([SLICE_KEYS.imageOrder, imagePlan.order]);
		imageSizesIndex = mainEntries.length;
		mainEntries.push([SLICE_KEYS.imageSizes, imagePlan.sizes]);
	}

	mainEntries.push([SLICE_KEYS.meta, { updatedAt: Date.now(), schemaVersion: SCHEMA_VERSION }]);

	const saved = await executeWritePlan(db, {
		mainEntries,
		clearStrokesStore,
		putStrokes,
		deleteStrokeIds,
		clearImagesStore: imagePlan?.clearStore ?? false,
		putImages: imagePlan?.put ?? [],
		deleteImageIds: imagePlan?.deleteIds ?? []
	});

	if (!saved && imagePlan && imagePlan.put.length > 0) {
		// Quota fallback: preserve non-image slices without image blobs
		const fallbackEntries = mainEntries.slice();
		if (imageOrderIndex >= 0) {
			fallbackEntries[imageOrderIndex] = [SLICE_KEYS.imageOrder, []];
		}
		if (imageSizesIndex >= 0) {
			fallbackEntries[imageSizesIndex] = [SLICE_KEYS.imageSizes, {}];
		}
		await executeWritePlan(db, {
			mainEntries: fallbackEntries,
			clearStrokesStore,
			putStrokes,
			deleteStrokeIds,
			clearImagesStore: true,
			putImages: [],
			deleteImageIds: []
		});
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
			const tx = db.transaction([STORE_NAME, STROKES_STORE, IMAGES_STORE], 'readwrite');
			const mainStore = tx.objectStore(STORE_NAME);
			mainStore.delete(DEFAULT_KEY);
			for (const key of Object.values(SLICE_KEYS)) {
				mainStore.delete(key);
			}
			tx.objectStore(STROKES_STORE).clear();
			tx.objectStore(IMAGES_STORE).clear();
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
