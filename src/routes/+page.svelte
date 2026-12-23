<script module lang="ts">
	import { createLazyComponent } from '#lib/ui/lazy-component.svelte.ts';

	const confirmDialog = createLazyComponent(
		() => import('#lib/components/ui/ConfirmDialog.svelte')
	);
	const capturePopover = createLazyComponent(
		() => import('#lib/components/workspace/CapturePopover.svelte')
	);
	const chainPopover = createLazyComponent(
		() => import('#lib/components/workspace/ChainPopover.svelte')
	);
	const cameraCaptureModal = createLazyComponent(
		() => import('#lib/components/workspace/CameraCaptureModal.svelte')
	);
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import WorkspaceShell from '#lib/components/layout/WorkspaceShell.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';
	import CanvasStage from '#lib/components/workspace/CanvasStage.svelte';
	import InspectorPanel from '#lib/components/workspace/InspectorPanel.svelte';
	import ToolRail from '#lib/components/workspace/ToolRail.svelte';
	import { getSharedOcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelSelection } from '#lib/ocr/types.ts';
	import {
		clearThemePreference,
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';
	import { ToastStore } from '#lib/ui/toast.svelte.ts';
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

	const ocrSettings = getSharedOcrSettingsStore();
	const loadErrorToast = new ToastStore();

	let sidebarThin = $state<boolean>(loadSidebarThin());
	let inspectorWidth = $state<number>(loadInspectorWidth());
	let singleKeyShortcuts = $state<boolean>(loadSingleKeyShortcuts());
	let themePref = $state<ThemePreference>(loadThemePreference());
	let systemPrefersDark = $state(
		typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
	);
	let settingsOpen = $state(false);
	let clearConfirmOpen = $state(false);
	let clearAllConfirmOpen = $state(false);
	let cameraOpen = $state(false);

	const resolvedTheme = $derived(resolveTheme(themePref, systemPrefersDark));
	const themeLabel = $derived(
		themePref === 'system' ? 'System' : themePref === 'light' ? 'Light' : 'Dark'
	);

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
		getResolvedTheme: () => resolvedTheme,
		isSettingsOpen: () => settingsOpen,
		closeSettings: () => {
			settingsOpen = false;
		},
		isModalOpen: () => clearConfirmOpen || clearAllConfirmOpen || cameraOpen,
		areSingleKeyShortcutsEnabled: () => singleKeyShortcuts,
		requestClear: () => {
			if (controller.hasContent) {
				clearConfirmOpen = true;
			}
		},
		toggleSidebar
	});

	$effect(() => {
		if (typeof document !== 'undefined') {
			document.documentElement.dataset.theme = resolvedTheme;
		}
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const onThemeChange = (e: MediaQueryListEvent) => {
			systemPrefersDark = e.matches;
			controller.scheduleRender();
		};
		mediaQuery.addEventListener('change', onThemeChange);
		return () => mediaQuery.removeEventListener('change', onThemeChange);
	});

	onDestroy(() => {
		controller.dispose();
		loadErrorToast.dispose();
	});

	function cycleTheme() {
		themePref = nextThemePreference(themePref);
		saveThemePreference(themePref);
		controller.scheduleRender();
	}

	function confirmClearCanvas() {
		clearConfirmOpen = false;
		controller.clearCanvas();
	}

	async function confirmClearAllData() {
		clearAllConfirmOpen = false;
		settingsOpen = false;
		await controller.clearAllData();
		await ocrSettings.resetAll();
		clearThemePreference();
		themePref = 'system';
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
	}

	const stageWidth = $derived(
		controller.viewportWidth || (typeof window !== 'undefined' ? window.innerWidth : 0)
	);
	const stageHeight = $derived(
		controller.viewportHeight || (typeof window !== 'undefined' ? window.innerHeight : 0)
	);
	const captureGroups = $derived(controller.captureGroups);
	const zoomedChainIndex = $derived(
		controller.zoomedChainId
			? controller.chains.findIndex((c) => c.id === controller.zoomedChainId)
			: -1
	);
	const zoomedChain = $derived(zoomedChainIndex >= 0 ? controller.chains[zoomedChainIndex] : null);
	const hasZoomedCapture = $derived(captureGroups.some((g) => g.open && g.zoomed));
	const anyConfirmOpen = $derived(clearConfirmOpen || clearAllConfirmOpen);
	const activeToast = $derived(loadErrorToast.message ?? ocrSettings.cacheToast);

	$effect(() => {
		if (!anyConfirmOpen || confirmDialog.Component) return;
		let cancelled = false;
		void confirmDialog.load().catch(() => {
			if (cancelled) return;
			clearConfirmOpen = false;
			clearAllConfirmOpen = false;
			loadErrorToast.show(
				'Could not load confirmation dialog. Check your connection and try again.'
			);
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (!cameraOpen || cameraCaptureModal.Component) return;
		let cancelled = false;
		void cameraCaptureModal.load().catch(() => {
			if (cancelled) return;
			cameraOpen = false;
			loadErrorToast.show('Could not load camera capture. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (!hasZoomedCapture || capturePopover.Component) return;
		let cancelled = false;
		void capturePopover.load().catch(() => {
			if (cancelled) return;
			controller.closePopover();
			loadErrorToast.show('Could not load capture dialog. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (!zoomedChain || chainPopover.Component) return;
		let cancelled = false;
		void chainPopover.load().catch(() => {
			if (cancelled) return;
			controller.closeChainPopover();
			loadErrorToast.show('Could not load group dialog. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});
</script>

<svelte:window
	onkeydown={controller.handleKeyDown}
	onkeyup={controller.handleKeyUp}
	onblur={controller.handleWindowBlur}
	onpaste={controller.handlePaste}
/>

<svelte:head>
	<title>Deriv — Math Scratchpad</title>
</svelte:head>

<WorkspaceShell {sidebarThin} theme={resolvedTheme}>
	{#snippet rail()}
		<ToolRail
			effectiveMode={controller.effectiveMode}
			penWidth={controller.penWidth}
			zoomPercent={controller.zoomPercent}
			canZoomIn={controller.canZoomIn}
			canZoomOut={controller.canZoomOut}
			undoCount={controller.undoCount}
			redoCount={controller.redoCount}
			hasContent={controller.hasContent}
			hasSelection={controller.hasSelection}
			{settingsOpen}
			activeModelSummary={ocrSettings.activeModelSummary}
			activeModelCacheState={ocrSettings.activeModelCacheState}
			{themePref}
			{themeLabel}
			{sidebarThin}
			onSetMode={controller.setMode}
			onSetPenWidth={controller.setPenWidth}
			onDeleteSelected={controller.deleteSelectedCaptureGroups}
			onImportScreenshot={controller.openScreenshotPicker}
			onCaptureCamera={() => (cameraOpen = true)}
			onUndo={controller.undo}
			onRedo={controller.redo}
			onRequestClear={() => {
				if (controller.hasContent) clearConfirmOpen = true;
			}}
			onFitAll={controller.fitAllContent}
			onZoomIn={controller.zoomIn}
			onZoomOut={controller.zoomOut}
			onResetView={controller.resetView}
			onToggleSettings={() => (settingsOpen = !settingsOpen)}
			onCycleTheme={cycleTheme}
			onToggleSidebar={toggleSidebar}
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
			{sidebarThin}
			{singleKeyShortcuts}
			width={inspectorWidth}
			activeProviderLabel={ocrSettings.activeProviderLabel}
			globalModelSummary={ocrSettings.activeModelSummary}
			modelOptions={ocrSettings.modelOptions}
			onResize={setInspectorWidth}
			onToggleSingleKeyShortcuts={toggleSingleKeyShortcuts}
			onCloseSettings={() => (settingsOpen = false)}
			onRequestClearAllData={() => (clearAllConfirmOpen = true)}
			onLoadError={(message: string) => loadErrorToast.show(message)}
		/>
	{/snippet}

	{#snippet overlays()}
		<Toast message={activeToast} />

		{#if capturePopover.Component}
			{@const CapturePopover = capturePopover.Component}
			{#each captureGroups as group, idx (group.id)}
				{#if group.open && group.zoomed}
					<CapturePopover
						{group}
						captureIndex={idx + 1}
						camera={controller.camera}
						{stageWidth}
						{stageHeight}
						effectiveMode={controller.effectiveMode}
						activeProviderLabel={ocrSettings.activeProviderLabel}
						globalModelSummary={ocrSettings.activeModelSummary}
						modelOptions={ocrSettings.modelOptions}
						isTransitioning={controller.transitioningCaptureId === group.id}
						onLatexChange={(latex: string) => controller.updateCaptureLatex(group.id, latex)}
						onChangeModel={(override: OcrModelSelection | null) =>
							controller.setCaptureModelOverride(group, override)}
						onDblClick={(e: MouseEvent) => controller.handlePopoverDblClick(e, group)}
						onRerun={() => controller.rerunCaptureGroup(group)}
						onCopy={() => void controller.copyForLlm(group)}
						onToggleZoom={() => controller.toggleCaptureZoom(group.id)}
						onDelete={() => controller.deleteCaptureGroup(group.id)}
						onClose={() => controller.closePopover(group.id)}
					/>
				{/if}
			{/each}
		{/if}

		{#if zoomedChain && chainPopover.Component}
			{@const ChainPopover = chainPopover.Component}
			<ChainPopover
				chain={zoomedChain}
				groupIndex={zoomedChainIndex + 1}
				groups={captureGroups}
				camera={controller.camera}
				{stageWidth}
				{stageHeight}
				format={controller.chainFormat}
				zoomed={true}
				copied={controller.copiedChainId === zoomedChain.id}
				onSetFormat={controller.setChainFormat}
				onLatexChange={controller.updateCaptureLatex}
				onCommentChange={controller.updateCaptureComment}
				onRerunCapture={controller.rerunCaptureGroup}
				onUnlinkCapture={controller.unlinkCapture}
				onCopy={() => void controller.copyChainOutput(zoomedChain)}
				onToggleZoom={() => controller.toggleChainZoom(zoomedChain.id)}
				onClose={controller.closeChainPopover}
			/>
		{/if}

		{#if clearConfirmOpen && confirmDialog.Component}
			{@const ConfirmDialog = confirmDialog.Component}
			<ConfirmDialog
				open={clearConfirmOpen}
				title="Clear canvas?"
				description="This removes all drawn strokes and capture groups from the current scratchpad."
				confirmLabel="Clear canvas"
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
				onConfirm={() => void confirmClearAllData()}
				onCancel={() => (clearAllConfirmOpen = false)}
			/>
		{/if}

		{#if cameraOpen && cameraCaptureModal.Component}
			{@const CameraCaptureModal = cameraCaptureModal.Component}
			<CameraCaptureModal
				open={cameraOpen}
				onClose={() => (cameraOpen = false)}
				onCapture={controller.importImageBlob}
				onCaptureCanvas={controller.importImageCanvas}
			/>
		{/if}
	{/snippet}
</WorkspaceShell>
