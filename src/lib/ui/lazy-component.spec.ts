import { describe, expect, it, vi } from 'vitest';
import { createLazyComponent } from './lazy-component.svelte.ts';

describe('createLazyComponent', () => {
	it('deduplicates concurrent load() calls and caches the resolved component', async () => {
		let resolveImport!: (mod: { default: string }) => void;
		const importer = vi.fn(
			() =>
				new Promise<{ default: string }>((resolve) => {
					resolveImport = resolve;
				})
		);
		const lazy = createLazyComponent(importer);
		expect(lazy.Component).toBeNull();

		const p1 = lazy.load();
		const p2 = lazy.load();
		expect(importer).toHaveBeenCalledTimes(1);

		resolveImport({ default: 'MyComponent' });
		await expect(Promise.all([p1, p2])).resolves.toEqual(['MyComponent', 'MyComponent']);
		expect(lazy.Component).toBe('MyComponent');

		await expect(lazy.load()).resolves.toBe('MyComponent');
		expect(importer).toHaveBeenCalledTimes(1);
	});

	it('clears pending promise after a rejected import so retries succeed', async () => {
		const importer = vi
			.fn<() => Promise<{ default: string }>>()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce({ default: 'Recovered' });
		const lazy = createLazyComponent(importer);

		await expect(lazy.load()).rejects.toThrow('offline');
		expect(lazy.Component).toBeNull();

		await expect(lazy.load()).resolves.toBe('Recovered');
		expect(importer).toHaveBeenCalledTimes(2);
		expect(lazy.Component).toBe('Recovered');
	});
});
