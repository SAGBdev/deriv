import {
	clearThemePreference,
	loadThemePreference,
	nextThemePreference,
	resolveTheme,
	saveThemePreference,
	type ThemePreference
} from './theme.ts';

function readSystemPrefersDark(): boolean {
	return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export class ThemeStore {
	themePref = $state<ThemePreference>(loadThemePreference());
	systemPrefersDark = $state(readSystemPrefersDark());

	readonly resolvedTheme = $derived(resolveTheme(this.themePref, this.systemPrefersDark));
	readonly themeLabel = $derived(
		this.themePref === 'system' ? 'System' : this.themePref === 'light' ? 'Light' : 'Dark'
	);

	cycle(): void {
		this.themePref = nextThemePreference(this.themePref);
		saveThemePreference(this.themePref);
	}

	clear(): void {
		clearThemePreference();
		this.themePref = 'system';
	}

	subscribeSystemPreference(): () => void {
		if (typeof window === 'undefined') return () => {};
		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		this.systemPrefersDark = mediaQuery.matches;
		const onChange = (event: MediaQueryListEvent) => {
			this.systemPrefersDark = event.matches;
		};
		mediaQuery.addEventListener('change', onChange);
		return () => mediaQuery.removeEventListener('change', onChange);
	}

	reset(): void {
		this.themePref = 'system';
		this.systemPrefersDark = readSystemPrefersDark();
	}
}

export const themeStore = new ThemeStore();
