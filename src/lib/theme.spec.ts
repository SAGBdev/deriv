import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	loadThemePreference,
	nextThemePreference,
	resolveTheme,
	saveThemePreference
} from './theme';

describe('theme preference utilities', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('cycles preferences in system -> light -> dark -> system order', () => {
		expect(nextThemePreference('system')).toBe('light');
		expect(nextThemePreference('light')).toBe('dark');
		expect(nextThemePreference('dark')).toBe('system');
	});

	it('resolves explicit and system preferences accurately', () => {
		expect(resolveTheme('light', true)).toBe('light');
		expect(resolveTheme('dark', false)).toBe('dark');
		expect(resolveTheme('system', true)).toBe('dark');
		expect(resolveTheme('system', false)).toBe('light');
	});

	it('loads and saves valid preferences via localStorage and falls back safely', () => {
		const store = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => {
				store.set(key, value);
			}
		});

		expect(loadThemePreference()).toBe('system');

		saveThemePreference('dark');
		expect(loadThemePreference()).toBe('dark');

		store.set('deriv:theme:v1', 'invalid');
		expect(loadThemePreference()).toBe('system');
	});
});
