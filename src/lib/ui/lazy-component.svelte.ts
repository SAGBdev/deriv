import { toastStore } from './toast.svelte.ts';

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

/**
 * Triggers a lazy component import whenever `isOpen()` becomes true, resetting
 * caller state and showing a toast if the import fails.
 */
export function loadLazyWhen<T>(
	loader: LazyComponent<T>,
	isOpen: () => boolean,
	onFail: () => void,
	errorMessage: string
): void {
	$effect(() => {
		if (!isOpen() || loader.Component) return;
		let cancelled = false;
		void loader.load().catch(() => {
			if (cancelled) return;
			onFail();
			toastStore.show(errorMessage, { tone: 'error' });
		});
		return () => {
			cancelled = true;
		};
	});
}
