import {
	IMAGE_SIZES_KEY,
	IMAGES_STORE,
	openDb,
	readAllKeysReq,
	readInTx,
	readPairInTx,
	readReq,
	runWriteTx,
	STATE_STORE
} from './idb-client.ts';
import {
	parseImageSizes,
	type CanvasImageWriteEntry,
	type PersistedCanvasImage,
	type PersistedImageRef
} from './schema.ts';

export const MAX_PERSISTED_SCREENSHOT_BYTES = 10 * 1024 * 1024;

export function sumImageSizes(sizes: Readonly<Record<string, number>>): number {
	let total = 0;
	for (const size of Object.values(sizes)) {
		total += size;
	}
	return total;
}

export function sameImageSizes(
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

export function findOrphanImageKeys(
	storedKeys: readonly IDBValidKey[],
	referencedIds: ReadonlySet<string>
): string[] {
	return storedKeys.filter(
		(key): key is string => typeof key === 'string' && !referencedIds.has(key)
	);
}

export function hydrateImageSizesFromStore(
	tx: IDBTransaction,
	store: IDBObjectStore,
	onReady: (sizes: Record<string, number>) => void
): void {
	readPairInTx(tx, store.getAllKeys(), store.getAll(), (rawKeys, rawValues) => {
		const keys: unknown[] = Array.isArray(rawKeys) ? rawKeys : [];
		const values: unknown[] = Array.isArray(rawValues) ? rawValues : [];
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
	});
}

export async function loadCanvasImagesAndReconcile(
	db: IDBDatabase,
	imageRefs: readonly PersistedImageRef[],
	rawSizes: unknown
): Promise<PersistedCanvasImage[]> {
	const images: PersistedCanvasImage[] = [];
	const referencedIds = new Set(imageRefs.map((ref) => ref.id));
	const liveSizes: Record<string, number> = {};
	const imgReadStore = db.transaction(IMAGES_STORE, 'readonly').objectStore(IMAGES_STORE);

	const [storedKeys, blobs] = await Promise.all([
		readAllKeysReq(imgReadStore),
		imageRefs.length > 0
			? Promise.all(imageRefs.map((ref) => readReq(imgReadStore, ref.id)))
			: Promise.resolve<unknown[]>([])
	]);

	for (let i = 0; i < imageRefs.length; i++) {
		const blob = blobs[i];
		const ref = imageRefs[i];
		if (typeof Blob !== 'undefined' && blob instanceof Blob && blob.size > 0) {
			images.push({ id: ref.id, rect: ref.rect, blob });
			liveSizes[ref.id] = blob.size;
		}
	}

	const orphanKeys = findOrphanImageKeys(storedKeys, referencedIds);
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

	return images;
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

	const savedIds: string[] = [];
	const committed = await runWriteTx(db, [STATE_STORE, IMAGES_STORE], (tx) => {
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

		readInTx(tx, stateStore.get(IMAGE_SIZES_KEY), (rawSizes) => {
			const parsed = parseImageSizes(rawSizes);
			if (parsed !== null) {
				applyBatch(parsed, false);
				return;
			}
			hydrateImageSizesFromStore(tx, imgStore, (hydrated) => applyBatch(hydrated, true));
		});
	});

	return committed ? savedIds : [];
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
		readInTx(
			tx,
			stateStore.get(IMAGE_SIZES_KEY),
			(rawSizes) => {
				const parsed = parseImageSizes(rawSizes);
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
			},
			false
		);
	});
}
