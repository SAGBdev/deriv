<script module lang="ts">
	import { createLazyComponent, loadLazyWhen } from '#lib/ui/lazy-component.svelte.ts';

	const confirmDialog = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('#lib/components/ui/ConfirmDialog.svelte')
			: Promise.reject(new Error('ConfirmDialog is client-only'))
	);
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import { focusTarget, provideFocusRegistry, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import WorkspaceShell from '#lib/components/layout/WorkspaceShell.svelte';
	import CanvasStage from '#lib/components/workspace/CanvasStage.svelte';
	import InspectorPanel from '#lib/components/workspace/InspectorPanel.svelte';
	import ToolRail from '#lib/components/workspace/ToolRail.svelte';
	import { getSharedOcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import { themeStore } from '#lib/theme.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';
	import { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';

	const SIDEBAR_STORAGE_KEY = 'deriv:sidebar-thin:v1';
	const INSPECTOR_WIDTH_KEY = 'deriv:inspector-width:v1';
	const MODE_GUIDE_KEY = 'deriv:mode-guide-collapsed:v1';
	const SINGLE_KEY_SHORTCUTS_KEY = 'deriv:single-key-shortcuts:v1';
	const DEFAULT_INSPECTOR_WIDTH = 352;

	function loadSingleKeyShortcuts(): boolean {
		if (typeof localStorage === 'undefined') return true;
		try {
			return localStorage.getItem(SINGLE_KEY_SHORTCUTS_KEY) !== '0';
		} catch {
			return true;
		}
	}

	function loadSidebarThin(): boolean {
		if (typeof localStorage === 'undefined') return false;
		try {
			return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
		} catch {
			return false;
		}
	}

	function loadInspectorWidth(): number {
		if (typeof localStorage === 'undefined') return DEFAULT_INSPECTOR_WIDTH;
		try {
			const raw = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
			if (Number.isFinite(raw) && raw >= 280 && raw <= 560) {
				return Math.round(raw);
			}
		} catch {
			// Ignore storage errors
		}
		return DEFAULT_INSPECTOR_WIDTH;
	}

	if (!useFocusRegistry()) {
		provideFocusRegistry();
	}
	const ocrSettings = getSharedOcrSettingsStore();

	let sidebarThin = $state<boolean>(loadSidebarThin());
	let inspectorWidth = $state<number>(loadInspectorWidth());
	let singleKeyShortcuts = $state<boolean>(loadSingleKeyShortcuts());
	let settingsOpen = $state(false);
	let clearConfirmOpen = $state(false);
	let clearAllConfirmOpen = $state(false);

	function toggleSidebar() {
		sidebarThin = !sidebarThin;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarThin ? '1' : '0');
		} catch {
			// Ignore storage quota errors
		}
	}

	function setInspectorWidth(nextWidth: number) {
		inspectorWidth = nextWidth;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(INSPECTOR_WIDTH_KEY, String(nextWidth));
		} catch {
			// Ignore storage quota errors
		}
	}

	function toggleSingleKeyShortcuts() {
		singleKeyShortcuts = !singleKeyShortcuts;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(SINGLE_KEY_SHORTCUTS_KEY, singleKeyShortcuts ? '1' : '0');
		} catch {
			// Ignore storage quota errors
		}
	}

	const controller = new CanvasController({
		recognizeWithModel: (input, override, options) =>
			ocrSettings.recognize(input, override, options),
		getModelLabel: (override) => ocrSettings.getSelectionLabel(override),
		getActiveModelSummary: () => ocrSettings.activeModelSummary,
		getResolvedTheme: () => themeStore.resolvedTheme,
		isSettingsOpen: () => settingsOpen,
		closeSettings: () => {
			settingsOpen = false;
		},
		isModalOpen: () => clearConfirmOpen || clearAllConfirmOpen,
		areSingleKeyShortcutsEnabled: () => singleKeyShortcuts,
		requestClear: () => {
			if (controller.hasContent) {
				clearConfirmOpen = true;
			}
		},
		toggleSidebar
	});

	$effect(() => {
		void themeStore.resolvedTheme;
		controller.scheduleRender();
	});

	onDestroy(() => {
		controller.dispose();
	});

	function confirmClearCanvas() {
		clearConfirmOpen = false;
		controller.clearCanvas();
	}

	async function confirmClearAllData() {
		clearAllConfirmOpen = false;
		settingsOpen = false;
		const results = await Promise.allSettled([controller.clearAllData(), ocrSettings.resetAll()]);
		themeStore.clear();
		sidebarThin = false;
		inspectorWidth = DEFAULT_INSPECTOR_WIDTH;
		singleKeyShortcuts = true;
		if (typeof localStorage !== 'undefined') {
			try {
				localStorage.removeItem(SIDEBAR_STORAGE_KEY);
				localStorage.removeItem(INSPECTOR_WIDTH_KEY);
				localStorage.removeItem(MODE_GUIDE_KEY);
				localStorage.removeItem(SINGLE_KEY_SHORTCUTS_KEY);
			} catch {
				// Ignore storage errors
			}
		}
		controller.scheduleRender();
		if (results.some((r) => r.status === 'rejected')) {
			toastStore.show('Cleared settings, but browser storage could not be fully wiped.', {
				tone: 'error'
			});
		}
	}

	const anyConfirmOpen = $derived(clearConfirmOpen || clearAllConfirmOpen);

	loadLazyWhen(
		confirmDialog,
		() => anyConfirmOpen,
		() => {
			clearConfirmOpen = false;
			clearAllConfirmOpen = false;
		},
		'Could not load confirmation dialog. Check your connection and try again.'
	);
</script>

<svelte:window
	onkeydown={controller.handleKeyDown}
	onkeyup={controller.handleKeyUp}
	onblur={controller.handleWindowBlur}
	onpaste={controller.handlePaste}
/>

<svelte:head>
	<title>Deriv — Math Scratchpad</title>
	<meta
		name="description"
		content="Infinite math scratchpad: write equations or import screenshots, capture regions, and get instant KaTeX-rendered LaTeX with in-browser ONNX, Ollama, or BYOK."
	/>
</svelte:head>

<WorkspaceShell {sidebarThin} theme={themeStore.resolvedTheme}>
	{#snippet rail()}
		<ToolRail
			state={{
				effectiveMode: controller.effectiveMode,
				penWidth: controller.penWidth,
				zoomPercent: controller.zoomPercent,
				canZoomIn: controller.canZoomIn,
				canZoomOut: controller.canZoomOut,
				undoCount: controller.undoCount,
				redoCount: controller.redoCount,
				hasContent: controller.hasContent,
				hasSelection: controller.hasSelection,
				settingsOpen,
				activeModelSummary: ocrSettings.activeModelSummary,
				activeModelCacheState: ocrSettings.activeModelCacheState,
				themePref: themeStore.themePref,
				themeLabel: themeStore.themeLabel,
				sidebarThin,
				singleKeyShortcuts
			}}
			actions={{
				onSetMode: controller.setMode,
				onSetPenWidth: controller.setPenWidth,
				onDeleteSelected: controller.deleteSelectedCaptureGroups,
				onImportScreenshot: controller.openScreenshotPicker,
				onCaptureCamera: controller.openCameraPicker,
				onUndo: controller.undo,
				onRedo: controller.redo,
				onRequestClear: () => {
					if (controller.hasContent) clearConfirmOpen = true;
				},
				onFitAll: controller.fitAllContent,
				onZoomIn: controller.zoomIn,
				onZoomOut: controller.zoomOut,
				onResetView: controller.resetView,
				onToggleSettings: () => (settingsOpen = !settingsOpen),
				onCycleTheme: () => themeStore.cycle(),
				onToggleSidebar: toggleSidebar
			}}
		/>
	{/snippet}

	{#snippet stage()}
		<CanvasStage {controller} />
	{/snippet}

	{#snippet inspector()}
		<InspectorPanel
			{controller}
			{ocrSettings}
			{settingsOpen}
			{singleKeyShortcuts}
			width={inspectorWidth}
			onResize={setInspectorWidth}
			onToggleSingleKeyShortcuts={toggleSingleKeyShortcuts}
			onCloseSettings={() => (settingsOpen = false)}
			onRequestClearAllData={() => (clearAllConfirmOpen = true)}
		/>
	{/snippet}

	{#snippet overlays()}
		{#if clearConfirmOpen && confirmDialog.Component}
			{@const ConfirmDialog = confirmDialog.Component}
			<ConfirmDialog
				open={clearConfirmOpen}
				title="Clear canvas?"
				description="This removes all drawn strokes and capture groups from the current scratchpad."
				confirmLabel="Clear canvas"
				fallbackFocus={[focusTarget('workspace-canvas'), focusTarget('workspace-main')]}
				onConfirm={confirmClearCanvas}
				onCancel={() => (clearConfirmOpen = false)}
			/>
		{/if}

		{#if clearAllConfirmOpen && confirmDialog.Component}
			{@const ConfirmDialog = confirmDialog.Component}
			<ConfirmDialog
				open={clearAllConfirmOpen}
				title="Clear all browser data?"
				description="This deletes your saved canvas, captures, screenshots, cached OCR models, API keys, and preferences from this browser."
				confirmLabel="Clear all data"
				fallbackFocus={[focusTarget('workspace-canvas'), focusTarget('workspace-main')]}
				onConfirm={() => void confirmClearAllData()}
				onCancel={() => (clearAllConfirmOpen = false)}
			/>
		{/if}
	{/snippet}
</WorkspaceShell>
