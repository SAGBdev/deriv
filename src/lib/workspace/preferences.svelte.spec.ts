import { beforeEach, describe, expect, it } from 'vitest';
import {
	DEFAULT_INSPECTOR_WIDTH,
	INSPECTOR_WIDTH_KEY,
	MAX_INSPECTOR_WIDTH,
	MIN_INSPECTOR_WIDTH,
	MODE_GUIDE_KEY,
	SIDEBAR_STORAGE_KEY,
	SINGLE_KEY_SHORTCUTS_KEY,
	WorkspacePreferencesStore
} from './preferences.svelte.ts';

describe('WorkspacePreferencesStore', () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it('loads default values when storage is empty', () => {
		const store = new WorkspacePreferencesStore();
		expect(store.sidebarThin).toBe(false);
		expect(store.inspectorWidth).toBe(DEFAULT_INSPECTOR_WIDTH);
		expect(store.singleKeyShortcuts).toBe(true);
		expect(store.modeGuideCollapsed).toBe(false);
	});

	it('hydrates persisted values from localStorage and ignores out-of-range widths', () => {
		localStorage.setItem(SIDEBAR_STORAGE_KEY, '1');
		localStorage.setItem(INSPECTOR_WIDTH_KEY, '412.6');
		localStorage.setItem(SINGLE_KEY_SHORTCUTS_KEY, '0');
		localStorage.setItem(MODE_GUIDE_KEY, '1');

		const store = new WorkspacePreferencesStore();
		expect(store.sidebarThin).toBe(true);
		expect(store.inspectorWidth).toBe(413);
		expect(store.singleKeyShortcuts).toBe(false);
		expect(store.modeGuideCollapsed).toBe(true);

		localStorage.setItem(INSPECTOR_WIDTH_KEY, '999');
		expect(new WorkspacePreferencesStore().inspectorWidth).toBe(DEFAULT_INSPECTOR_WIDTH);

		localStorage.setItem(INSPECTOR_WIDTH_KEY, '100');
		expect(new WorkspacePreferencesStore().inspectorWidth).toBe(DEFAULT_INSPECTOR_WIDTH);

		localStorage.setItem(INSPECTOR_WIDTH_KEY, 'not-a-number');
		expect(new WorkspacePreferencesStore().inspectorWidth).toBe(DEFAULT_INSPECTOR_WIDTH);
	});

	it('persists toggles and clamps inspectorWidth updates', () => {
		const store = new WorkspacePreferencesStore();

		store.toggleSidebar();
		expect(store.sidebarThin).toBe(true);
		expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('1');

		store.toggleSingleKeyShortcuts();
		expect(store.singleKeyShortcuts).toBe(false);
		expect(localStorage.getItem(SINGLE_KEY_SHORTCUTS_KEY)).toBe('0');

		store.toggleModeGuideCollapsed();
		expect(store.modeGuideCollapsed).toBe(true);
		expect(localStorage.getItem(MODE_GUIDE_KEY)).toBe('1');

		store.setInspectorWidth(120);
		expect(store.inspectorWidth).toBe(MIN_INSPECTOR_WIDTH);
		expect(localStorage.getItem(INSPECTOR_WIDTH_KEY)).toBe(String(MIN_INSPECTOR_WIDTH));

		store.setInspectorWidth(900);
		expect(store.inspectorWidth).toBe(MAX_INSPECTOR_WIDTH);
		expect(localStorage.getItem(INSPECTOR_WIDTH_KEY)).toBe(String(MAX_INSPECTOR_WIDTH));

		store.setInspectorWidth(402.4);
		expect(store.inspectorWidth).toBe(402);
		expect(localStorage.getItem(INSPECTOR_WIDTH_KEY)).toBe('402');

		store.setInspectorWidth(Number.NaN);
		expect(store.inspectorWidth).toBe(402);
	});

	it('resets reactive state and removes all four preference keys on clear()', () => {
		const store = new WorkspacePreferencesStore();
		store.toggleSidebar();
		store.setInspectorWidth(480);
		store.toggleSingleKeyShortcuts();
		store.toggleModeGuideCollapsed();

		store.clear();

		expect(store.sidebarThin).toBe(false);
		expect(store.inspectorWidth).toBe(DEFAULT_INSPECTOR_WIDTH);
		expect(store.singleKeyShortcuts).toBe(true);
		expect(store.modeGuideCollapsed).toBe(false);

		expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBeNull();
		expect(localStorage.getItem(INSPECTOR_WIDTH_KEY)).toBeNull();
		expect(localStorage.getItem(SINGLE_KEY_SHORTCUTS_KEY)).toBeNull();
		expect(localStorage.getItem(MODE_GUIDE_KEY)).toBeNull();
	});
});
