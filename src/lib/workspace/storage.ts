import type { Camera, Stroke } from '#lib/canvas/types.ts';
import { serializeCaptures, serializeLinks, serializeStrokeRecord } from './persistence-codec.ts';
import {
	clearCachedDb,
	executeWritePlan,
	openDb,
	readAllRequest,
	readRequest
} from './storage-idb.ts';
import {
	applyImageStorageBudget,
	planFullImageWrite,
	planImageDeltaWrite,
	type ResolvedImagePlan
} from './storage-image-budget.ts';
import { migrateLegacyDataIfNeeded, resetMigratedDbs } from './storage-migration.ts';
import {
	DB_NAME,
	DEFAULT_KEY,
	IMAGES_STORE,
	MAX_PERSISTED_SCREENSHOT_BYTES,
	SCHEMA_VERSION,
	SLICE_KEYS,
	STORE_NAME,
	STROKES_STORE,
	type ImageDeltaInput,
	type PersistedCanvasImage,
	type PersistedCanvasState,
	type PersistedCaptureGroup,
	type PersistedCaptureLink,
	type SaveCanvasSlicesInput,
	type StorageSlice,
	type StrokeDeltaInput
} from './storage-schema.ts';
import {
	isFiniteNumber,
	isValidStroke,
	orderByIds,
	parseImageSizes,
	parsePersistedCanvasState,
	parsePersistedImage
} from './storage-validation.ts';

export {
	applyImageStorageBudget,
	MAX_PERSISTED_SCREENSHOT_BYTES,
	parsePersistedCanvasState,
	type ImageDeltaInput,
	type PersistedCanvasImage,
	type PersistedCanvasState,
	type PersistedCaptureGroup,
	type PersistedCaptureLink,
	type SaveCanvasSlicesInput,
	type StorageSlice,
	type StrokeDeltaInput
};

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

async function resolveImagePlan(
	db: IDBDatabase,
	input: SaveCanvasSlicesInput
): Promise<ResolvedImagePlan | null> {
	if (input.images !== undefined) {
		return planFullImageWrite(input.images);
	}

	if (input.imageDelta !== undefined) {
		let knownSizes: Record<string, number>;
		if (!input.imageDelta.sizesById) {
			try {
				const tx = db.transaction(STORE_NAME, 'readonly');
				const rawSizes = await readRequest(tx.objectStore(STORE_NAME), SLICE_KEYS.imageSizes);
				knownSizes = parseImageSizes(rawSizes);
			} catch {
				knownSizes = {};
			}
		} else {
			knownSizes = { ...input.imageDelta.sizesById };
		}

		return planImageDeltaWrite(input.imageDelta, knownSizes);
	}

	return null;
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
		mainEntries.push([SLICE_KEYS.captures, serializeCaptures(input.captures)]);
	}

	if (input.links !== undefined) {
		mainEntries.push([SLICE_KEYS.links, serializeLinks(input.links)]);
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
	resetMigratedDbs();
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
