import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeStore } from './theme.svelte';

describe('ThemeStore', () => {
	beforeEach(() => {
		localStorage.clear();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('cycles preferences, persists them, and clears back to system', () => {
		const theme = new ThemeStore();
		expect(theme.themePref).toBe('system');
		expect(theme.themeLabel).toBe('System');

		theme.cycle();
		expect(theme.themePref).toBe('dark');
		expect(theme.themeLabel).toBe('Dark');
		expect(theme.resolvedTheme).toBe('dark');
		expect(localStorage.getItem('deriv:theme:v1')).toBe('dark');

		theme.cycle();
		expect(theme.themePref).toBe('light');
		expect(theme.themeLabel).toBe('Light');
		expect(theme.resolvedTheme).toBe('light');
		expect(localStorage.getItem('deriv:theme:v1')).toBe('light');

		theme.clear();
		expect(theme.themePref).toBe('system');
		expect(localStorage.getItem('deriv:theme:v1')).toBeNull();
	});

	it('subscribes to prefers-color-scheme changes and cleans up listener', () => {
		const listeners: ((event: MediaQueryListEvent) => void)[] = [];
		const removeEventListener = vi.fn();
		const mediaQuery = {
			matches: true,
			addEventListener: vi.fn((_type: string, cb: (event: MediaQueryListEvent) => void) => {
				listeners.push(cb);
			}),
			removeEventListener
		} as unknown as MediaQueryList;
		vi.spyOn(window, 'matchMedia').mockReturnValue(mediaQuery);

		const theme = new ThemeStore();
		const unsubscribe = theme.subscribeSystemPreference();
		expect(theme.systemPrefersDark).toBe(true);
		expect(theme.resolvedTheme).toBe('dark');
		expect(listeners).toHaveLength(1);

		listeners[0]({ matches: false } as MediaQueryListEvent);
		expect(theme.systemPrefersDark).toBe(false);
		expect(theme.resolvedTheme).toBe('light');

		unsubscribe();
		expect(removeEventListener).toHaveBeenCalledWith('change', listeners[0]);

		theme.reset();
		expect(theme.themePref).toBe('system');
	});
});
