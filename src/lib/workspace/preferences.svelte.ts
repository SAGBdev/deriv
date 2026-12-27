export const SIDEBAR_STORAGE_KEY = 'deriv:sidebar-thin:v1';
export const INSPECTOR_WIDTH_KEY = 'deriv:inspector-width:v1';
export const MODE_GUIDE_KEY = 'deriv:mode-guide-collapsed:v1';
export const SINGLE_KEY_SHORTCUTS_KEY = 'deriv:single-key-shortcuts:v1';

export const MIN_INSPECTOR_WIDTH = 280;
export const MAX_INSPECTOR_WIDTH = 560;
export const DEFAULT_INSPECTOR_WIDTH = 352;

function clampInspectorWidth(value: number): number {
	return Math.min(MAX_INSPECTOR_WIDTH, Math.max(MIN_INSPECTOR_WIDTH, Math.round(value)));
}

function readStorageItem(key: string): string | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStorageItem(key: string, value: string): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(key, value);
	} catch {
		// Ignore storage quota errors
	}
}

function removeStorageItem(key: string): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.removeItem(key);
	} catch {
		// Ignore storage errors
	}
}

function loadSidebarThin(): boolean {
	return readStorageItem(SIDEBAR_STORAGE_KEY) === '1';
}

function loadInspectorWidth(): number {
	const raw = readStorageItem(INSPECTOR_WIDTH_KEY);
	if (raw === null) return DEFAULT_INSPECTOR_WIDTH;
	const parsed = Number(raw);
	if (Number.isFinite(parsed) && parsed >= MIN_INSPECTOR_WIDTH && parsed <= MAX_INSPECTOR_WIDTH) {
		return Math.round(parsed);
	}
	return DEFAULT_INSPECTOR_WIDTH;
}

function loadSingleKeyShortcuts(): boolean {
	return readStorageItem(SINGLE_KEY_SHORTCUTS_KEY) !== '0';
}

function loadModeGuideCollapsed(): boolean {
	return readStorageItem(MODE_GUIDE_KEY) === '1';
}

export class WorkspacePreferencesStore {
	sidebarThin = $state<boolean>(loadSidebarThin());
	inspectorWidth = $state<number>(loadInspectorWidth());
	singleKeyShortcuts = $state<boolean>(loadSingleKeyShortcuts());
	modeGuideCollapsed = $state<boolean>(loadModeGuideCollapsed());

	toggleSidebar = (): void => {
		this.sidebarThin = !this.sidebarThin;
		writeStorageItem(SIDEBAR_STORAGE_KEY, this.sidebarThin ? '1' : '0');
	};

	setInspectorWidth = (nextWidth: number): void => {
		if (!Number.isFinite(nextWidth)) return;
		const clamped = clampInspectorWidth(nextWidth);
		this.inspectorWidth = clamped;
		writeStorageItem(INSPECTOR_WIDTH_KEY, String(clamped));
	};

	toggleSingleKeyShortcuts = (): void => {
		this.singleKeyShortcuts = !this.singleKeyShortcuts;
		writeStorageItem(SINGLE_KEY_SHORTCUTS_KEY, this.singleKeyShortcuts ? '1' : '0');
	};

	toggleModeGuideCollapsed = (): void => {
		this.modeGuideCollapsed = !this.modeGuideCollapsed;
		writeStorageItem(MODE_GUIDE_KEY, this.modeGuideCollapsed ? '1' : '0');
	};

	clear(): void {
		this.sidebarThin = false;
		this.inspectorWidth = DEFAULT_INSPECTOR_WIDTH;
		this.singleKeyShortcuts = true;
		this.modeGuideCollapsed = false;
		removeStorageItem(SIDEBAR_STORAGE_KEY);
		removeStorageItem(INSPECTOR_WIDTH_KEY);
		removeStorageItem(MODE_GUIDE_KEY);
		removeStorageItem(SINGLE_KEY_SHORTCUTS_KEY);
	}
}

export const workspacePreferences = new WorkspacePreferencesStore();
