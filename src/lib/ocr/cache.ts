const KNOWN_CACHE_PREFIXES = ['transformers-cache', 'onnx'];

export interface ClearCacheResult {
	deletedCaches: string[];
	supported: boolean;
}

export async function clearModelCaches(): Promise<ClearCacheResult> {
	if (typeof caches === 'undefined') {
		return { deletedCaches: [], supported: false };
	}

	const keys = await caches.keys();
	const targets = keys.filter((key) =>
		KNOWN_CACHE_PREFIXES.some((prefix) => key.toLowerCase().includes(prefix))
	);

	const deletedCaches: string[] = [];
	for (const key of targets) {
		const removed = await caches.delete(key);
		if (removed) deletedCaches.push(key);
	}

	return { deletedCaches, supported: true };
}
