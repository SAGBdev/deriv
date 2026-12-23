import { serializeImageRecord } from './persistence-codec.ts';
import {
	MAX_PERSISTED_SCREENSHOT_BYTES,
	type ImageDeltaInput,
	type PersistedCanvasImage
} from './storage-schema.ts';

export interface ImageBudgetSelection<T> {
	kept: T[];
	evicted: T[];
}

export function selectImagesWithinBudget<T>(
	items: readonly T[],
	getByteSize: (item: T) => number,
	maxBytes: number = MAX_PERSISTED_SCREENSHOT_BYTES
): ImageBudgetSelection<T> {
	const budget = Math.max(0, maxBytes);
	let usedBytes = 0;
	const kept: T[] = [];
	const evicted: T[] = [];

	for (let i = items.length - 1; i >= 0; i--) {
		const item = items[i];
		const size = getByteSize(item);
		if (size > 0 && usedBytes + size <= budget) {
			usedBytes += size;
			kept.push(item);
		} else {
			evicted.push(item);
		}
	}

	kept.reverse();
	evicted.reverse();
	return { kept, evicted };
}

/**
 * Enforces a strict total byte cap on persisted canvas images.
 * Retains the newest images first; older images exceeding the budget are dropped.
 */
export function applyImageStorageBudget(
	images: readonly PersistedCanvasImage[],
	maxBytes: number = MAX_PERSISTED_SCREENSHOT_BYTES
): PersistedCanvasImage[] {
	const { kept } = selectImagesWithinBudget(images, (item) => item.blob.size, maxBytes);
	return kept.map(serializeImageRecord);
}

export interface ResolvedImagePlan {
	clearStore: boolean;
	put: PersistedCanvasImage[];
	deleteIds: string[];
	order: string[];
	sizes: Record<string, number>;
}

export function planFullImageWrite(
	images: readonly PersistedCanvasImage[],
	maxBytes: number = MAX_PERSISTED_SCREENSHOT_BYTES
): ResolvedImagePlan {
	const budgeted = applyImageStorageBudget(images, maxBytes);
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

export function planImageDeltaWrite(
	delta: ImageDeltaInput,
	knownSizes: Readonly<Record<string, number>>,
	maxBytes: number = MAX_PERSISTED_SCREENSHOT_BYTES
): ResolvedImagePlan {
	const sizes: Record<string, number> = { ...knownSizes };
	const putById = new Map<string, PersistedCanvasImage>();
	for (const img of delta.put) {
		putById.set(img.id, serializeImageRecord(img));
		sizes[img.id] = img.blob.size;
	}

	// Enforce strict 10 MB total byte cap across ordered images (newest kept first)
	const { kept: keptOrder, evicted: evictedIds } = selectImagesWithinBudget(
		delta.order,
		(id) => sizes[id] ?? 0,
		maxBytes
	);
	const keptSet = new Set(keptOrder);

	const keptSizes: Record<string, number> = {};
	for (const id of keptOrder) {
		keptSizes[id] = sizes[id] ?? 0;
	}

	const filteredPut: PersistedCanvasImage[] = [];
	for (const [id, img] of putById) {
		if (keptSet.has(id)) {
			filteredPut.push(img);
		}
	}

	const allDeleteIds = new Set<string>(delta.deleteIds);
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
