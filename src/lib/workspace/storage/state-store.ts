import type { Stroke } from '#lib/canvas/types.ts';
import {
	IMAGE_SIZES_KEY,
	IMAGES_STORE,
	LEGACY_STATE_KEY,
	META_KEY,
	openDb,
	readReq,
	runWriteTx,
	STATE_STORE,
	STROKES_KEY
} from './idb-client.ts';
import { loadCanvasImagesAndReconcile } from './image-store.ts';
import {
	cloneCapture,
	cloneRect,
	parseLegacySnapshot,
	parseMeta,
	parseStrokesRecord,
	SCHEMA_VERSION,
	type PersistedCanvasState,
	type SaveCanvasStateInput,
	type SaveCanvasStateOptions,
	type StoredWorkspaceMeta,
	type StoredWorkspaceStrokes
} from './schema.ts';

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

		const images = await loadCanvasImagesAndReconcile(db, snapshot.imageRefs, rawSizes);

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

export async function clearCanvasState(): Promise<void> {
	const db = await openDb();
	if (!db) return;
	await runWriteTx(db, [STATE_STORE, IMAGES_STORE], (tx) => {
		tx.objectStore(STATE_STORE).clear();
		tx.objectStore(IMAGES_STORE).clear();
	});
}
