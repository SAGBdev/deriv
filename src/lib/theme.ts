export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'deriv:theme:v1';

export function loadThemePreference(): ThemePreference {
	if (typeof localStorage === 'undefined') return 'system';
	try {
		const raw = localStorage.getItem(THEME_STORAGE_KEY);
		if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
	} catch {
		// ignore
	}
	return 'system';
}

export function saveThemePreference(pref: ThemePreference): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(THEME_STORAGE_KEY, pref);
	} catch {
		// ignore
	}
}

export function clearThemePreference(): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.removeItem(THEME_STORAGE_KEY);
	} catch {
		// ignore
	}
}

export function nextThemePreference(current: ThemePreference): ThemePreference {
	if (current === 'system') return 'light';
	if (current === 'light') return 'dark';
	return 'system';
}

export function resolveTheme(pref: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
	if (pref === 'system') return systemPrefersDark ? 'dark' : 'light';
	return pref;
}
