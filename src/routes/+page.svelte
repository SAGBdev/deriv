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
	import { getSharedOcrContext } from '#lib/ocr/runtime.svelte.ts';
	import { themeStore } from '#lib/theme.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';
	import { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';
	import { workspacePreferences } from '#lib/workspace/preferences.svelte.ts';

	if (!useFocusRegistry()) {
		provideFocusRegistry();
	}
	const ocr = getSharedOcrContext();

	let settingsOpen = $state(false);
	let clearConfirmOpen = $state(false);
	let clearAllConfirmOpen = $state(false);

	const controller = new CanvasController({
		recognizeWithModel: (input, override, options) =>
			ocr.runtime.recognize(input, override, options),
		getModelLabel: (override) => ocr.settings.getSelectionLabel(override),
		getActiveModelSummary: () => ocr.settings.activeModelSummary,
		getResolvedTheme: () => themeStore.resolvedTheme,
		isSettingsOpen: () => settingsOpen,
		closeSettings: () => {
			settingsOpen = false;
		},
		isModalOpen: () => clearConfirmOpen || clearAllConfirmOpen,
		hasVisibleToast: () => toastStore.message !== null,
		notify: (message, tone) => toastStore.show(message, { tone }),
		areSingleKeyShortcutsEnabled: () => workspacePreferences.singleKeyShortcuts,
		requestClear: () => {
			if (controller.hasContent) {
				clearConfirmOpen = true;
			}
		},
		toggleSidebar: workspacePreferences.toggleSidebar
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
		const results = await Promise.allSettled([controller.clearAllData(), ocr.runtime.resetAll()]);
		themeStore.clear();
		workspacePreferences.clear();
		controller.scheduleRender();
		if (results.some((r) => r.status === 'rejected')) {
			toastStore.show('Cleared settings, but browser storage could not be fully wiped.', {
				tone: 'error'
			});
		} else {
			toastStore.show('Cleared all saved browser data', { tone: 'status' });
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
	<link rel="canonical" href="https://deriv.sagb.dev/" />
	<meta property="og:url" content="https://deriv.sagb.dev/" />
	<meta property="og:title" content="Deriv — Infinite Math Scratchpad &amp; Quick OCR" />
	<meta
		property="og:description"
		content="Write math freely or snap a photo. Instant KaTeX-rendered LaTeX powered by in-browser ONNX, Ollama, or BYOK — zero login required."
	/>
	<meta name="twitter:title" content="Deriv — Infinite Math Scratchpad &amp; Quick OCR" />
	<meta
		name="twitter:description"
		content="Write math freely or snap a photo. Instant KaTeX-rendered LaTeX powered by in-browser ONNX, Ollama, or BYOK — zero login required."
	/>
</svelte:head>

<WorkspaceShell sidebarThin={workspacePreferences.sidebarThin} theme={themeStore.resolvedTheme}>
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
				activeModelSummary: ocr.settings.activeModelSummary,
				activeModelCacheState: ocr.activeModelCacheState,
				themePref: themeStore.themePref,
				themeLabel: themeStore.themeLabel,
				sidebarThin: workspacePreferences.sidebarThin,
				singleKeyShortcuts: workspacePreferences.singleKeyShortcuts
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
				onToggleSidebar: workspacePreferences.toggleSidebar
			}}
		/>
	{/snippet}

	{#snippet stage()}
		<CanvasStage {controller} />
	{/snippet}

	{#snippet inspector()}
		<InspectorPanel
			{controller}
			{ocr}
			{settingsOpen}
			singleKeyShortcuts={workspacePreferences.singleKeyShortcuts}
			width={workspacePreferences.inspectorWidth}
			onResize={workspacePreferences.setInspectorWidth}
			onToggleSingleKeyShortcuts={workspacePreferences.toggleSingleKeyShortcuts}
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
