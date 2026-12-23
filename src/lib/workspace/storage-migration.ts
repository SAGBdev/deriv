import {
	serializeCaptures,
	serializeImageRecord,
	serializeLinks,
	serializeStrokeRecord
} from './persistence-codec.ts';
import { readRequest } from './storage-idb.ts';
import { applyImageStorageBudget } from './storage-image-budget.ts';
import {
	DEFAULT_KEY,
	IMAGES_STORE,
	SCHEMA_VERSION,
	SLICE_KEYS,
	STORE_NAME,
	STROKES_STORE
} from './storage-schema.ts';
import { isFiniteNumber, parsePersistedCanvasState } from './storage-validation.ts';

let migratedDbs = new WeakSet<IDBDatabase>();

export function resetMigratedDbs(): void {
	migratedDbs = new WeakSet<IDBDatabase>();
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
export async function migrateLegacyDataIfNeeded(db: IDBDatabase): Promise<void> {
	if (migratedDbs.has(db)) return;

	try {
		const checkTx = db.transaction(STORE_NAME, 'readonly');
		const checkStore = checkTx.objectStore(STORE_NAME);
		const [meta, camera, legacyStrokes, captures, links, legacyImages, legacyDefault] =
			await Promise.all([
				readRequest(checkStore, SLICE_KEYS.meta),
				readRequest(checkStore, SLICE_KEYS.camera),
				readRequest(checkStore, SLICE_KEYS.strokes),
				readRequest(checkStore, SLICE_KEYS.captures),
				readRequest(checkStore, SLICE_KEYS.links),
				readRequest(checkStore, SLICE_KEYS.images),
				readRequest(checkStore, DEFAULT_KEY)
			]);
		if (isV2Meta(meta)) {
			migratedDbs.add(db);
			return;
		}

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

		const committed = await new Promise<boolean>((resolve) => {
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
					mainStore.put(serializeCaptures(parsed.captures), SLICE_KEYS.captures);
					mainStore.put(serializeLinks(parsed.links), SLICE_KEYS.links);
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

				tx.oncomplete = () => resolve(true);
				tx.onerror = () => resolve(false);
				tx.onabort = () => resolve(false);
			} catch {
				resolve(false);
			}
		});

		if (committed) {
			migratedDbs.add(db);
		}
	} catch {
		// Ignore migration read errors
	}
}
