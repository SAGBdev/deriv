const KNOWN_CACHE_PREFIXES = ['transformers-cache', 'onnx'];

export interface ClearCacheResult {
	deletedCaches: string[];
	supported: boolean;
}

export interface ModelCacheTarget {
	id: string;
	modelId: string;
}

export interface ModelCacheEntry {
	cached: boolean;
	bytes: number;
	fileCount: number;
}

export interface ModelCacheSnapshot {
	supported: boolean;
	entries: Record<string, ModelCacheEntry>;
	totalBytes: number;
	cachedCount: number;
}

function isModelCacheName(name: string): boolean {
	const lower = name.toLowerCase();
	return KNOWN_CACHE_PREFIXES.some((prefix) => lower.includes(prefix));
}

function isWeightAssetUrl(url: string): boolean {
	const pathOnly = url.split(/[?#]/, 1)[0].toLowerCase();
	return pathOnly.endsWith('.onnx') || pathOnly.endsWith('.onnx_data');
}

function normalizeUrlForMatch(url: string): string {
	try {
		return decodeURIComponent(url).toLowerCase();
	} catch {
		return url.toLowerCase();
	}
}

export function formatByteSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	const mb = bytes / (1024 * 1024);
	if (mb >= 1024) {
		return `${(mb / 1024).toFixed(1)} GB`;
	}
	if (mb >= 1) {
		return `${Math.round(mb)} MB`;
	}
	const kb = bytes / 1024;
	if (kb >= 1) {
		return `${Math.round(kb)} KB`;
	}
	return `${Math.round(bytes)} B`;
}

export async function inspectModelCaches(
	targets: readonly ModelCacheTarget[]
): Promise<ModelCacheSnapshot> {
	const entries: Record<string, ModelCacheEntry> = {};
	const hasWeight = new Map<string, boolean>();
	for (const target of targets) {
		entries[target.id] = { cached: false, bytes: 0, fileCount: 0 };
		hasWeight.set(target.id, false);
	}

	if (typeof caches === 'undefined') {
		return { supported: false, entries, totalBytes: 0, cachedCount: 0 };
	}

	try {
		const cacheNames = (await caches.keys()).filter(isModelCacheName);
		const normalizedTargets = targets.map((target) => ({
			id: target.id,
			needle: target.modelId.toLowerCase()
		}));

		await Promise.all(
			cacheNames.map(async (cacheName) => {
				const cache = await caches.open(cacheName);
				const requests = await cache.keys();

				const matchedRequests: Array<{ request: Request; targetId: string }> = [];
				for (const request of requests) {
					const normalizedUrl = normalizeUrlForMatch(request.url);
					const matched = normalizedTargets.find((t) => normalizedUrl.includes(t.needle));
					if (!matched) continue;

					const entry = entries[matched.id];
					entry.fileCount += 1;
					if (isWeightAssetUrl(request.url)) {
						hasWeight.set(matched.id, true);
					}
					matchedRequests.push({ request, targetId: matched.id });
				}

				await Promise.all(
					matchedRequests.map(async ({ request, targetId }) => {
						try {
							const response = await cache.match(request);
							const contentLength = response?.headers.get('content-length');
							if (contentLength) {
								const parsed = Number.parseInt(contentLength, 10);
								if (Number.isFinite(parsed) && parsed > 0) {
									entries[targetId].bytes += parsed;
								}
							}
						} catch {
							// Ignore unreadable cache entries
						}
					})
				);
			})
		);
	} catch {
		return { supported: false, entries, totalBytes: 0, cachedCount: 0 };
	}

	let totalBytes = 0;
	let cachedCount = 0;
	for (const target of targets) {
		const entry = entries[target.id];
		if (hasWeight.get(target.id)) {
			entry.cached = true;
			cachedCount += 1;
			totalBytes += entry.bytes;
		}
	}

	return { supported: true, entries, totalBytes, cachedCount };
}

export async function clearModelCaches(): Promise<ClearCacheResult> {
	if (typeof caches === 'undefined') {
		return { deletedCaches: [], supported: false };
	}

	try {
		const keys = await caches.keys();
		const targets = keys.filter(isModelCacheName);

		const deletedCaches: string[] = [];
		for (const key of targets) {
			const removed = await caches.delete(key);
			if (removed) deletedCaches.push(key);
		}

		return { deletedCaches, supported: true };
	} catch {
		return { deletedCaches: [], supported: false };
	}
}
