export interface LazyComponent<T> {
	readonly Component: T | null;
	load(): Promise<T>;
}

/**
 * Caches a dynamically imported Svelte component at module scope so closing and
 * reopening a modal or popover renders synchronously without repeat network checks.
 */
export function createLazyComponent<T>(importer: () => Promise<{ default: T }>): LazyComponent<T> {
	let resolved = $state.raw<T | null>(null);
	let pending: Promise<T> | null = null;

	return {
		get Component() {
			return resolved;
		},
		load(): Promise<T> {
			if (resolved !== null) return Promise.resolve(resolved);
			if (!pending) {
				pending = importer()
					.then((mod) => {
						resolved = mod.default;
						return resolved;
					})
					.catch((err: unknown) => {
						pending = null;
						throw err;
					});
			}
			return pending;
		}
	};
}
