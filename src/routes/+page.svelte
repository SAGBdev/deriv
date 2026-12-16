<script lang="ts">
	import WorkspaceShell from '#lib/components/layout/WorkspaceShell.svelte';
	import OcrSettingsPanel from '#lib/components/ocr/OcrSettingsPanel.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';
	import CanvasStage from '#lib/components/workspace/CanvasStage.svelte';
	import CapturePopover from '#lib/components/workspace/CapturePopover.svelte';
	import ChainPopover from '#lib/components/workspace/ChainPopover.svelte';
	import ToolRail from '#lib/components/workspace/ToolRail.svelte';
	import CameraCaptureModal from '#lib/components/workspace/CameraCaptureModal.svelte';
	import { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelSelection } from '#lib/ocr/types.ts';
	import {
		clearThemePreference,
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';
	import { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';

	const SIDEBAR_STORAGE_KEY = 'deriv:sidebar-thin:v1';

	function loadSidebarThin(): boolean {
		if (typeof localStorage === 'undefined') return false;
		try {
			return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
		} catch {
			return false;
		}
	}

	const ocrSettings = new OcrSettingsStore();

	let sidebarThin = $state<boolean>(loadSidebarThin());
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
		isClearConfirmOpen: () => clearConfirmOpen || clearAllConfirmOpen,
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
		if (typeof localStorage !== 'undefined') {
			try {
				localStorage.removeItem(SIDEBAR_STORAGE_KEY);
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
	const zoomedChain = $derived(
		controller.zoomedChainId
			? (controller.chains.find((c) => c.id === controller.zoomedChainId) ?? null)
			: null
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
</svelte:head>

<WorkspaceShell {sidebarThin} theme={resolvedTheme}>
	{#snippet rail()}
		<ToolRail
			effectiveMode={controller.effectiveMode}
			penWidth={controller.penWidth}
			zoomPercent={controller.zoomPercent}
			undoCount={controller.undoCount}
			redoCount={controller.redoCount}
			hasContent={controller.hasContent}
			hasSelection={controller.hasSelection}
			{settingsOpen}
			activeModelSummary={ocrSettings.activeModelSummary}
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
			onResetView={controller.resetView}
			onToggleSettings={() => (settingsOpen = !settingsOpen)}
			onCycleTheme={cycleTheme}
			onToggleSidebar={toggleSidebar}
		/>
	{/snippet}

	{#snippet stage()}
		<CanvasStage
			{controller}
			activeProviderLabel={ocrSettings.activeProvider.label}
			globalModelSummary={ocrSettings.activeModelSummary}
			modelOptions={ocrSettings.modelOptions}
		/>
	{/snippet}

	{#snippet overlays()}
		<Toast message={ocrSettings.cacheToast} />

		{#if settingsOpen}
			<OcrSettingsPanel
				settings={ocrSettings}
				{sidebarThin}
				onClose={() => (settingsOpen = false)}
				onProviderChange={() => controller.closePopover()}
				onRequestClearAllData={() => (clearAllConfirmOpen = true)}
			/>
		{/if}

		{#each captureGroups as group (group.id)}
			{#if group.open && group.zoomed}
				<CapturePopover
					{group}
					camera={controller.camera}
					{stageWidth}
					{stageHeight}
					effectiveMode={controller.effectiveMode}
					activeProviderLabel={ocrSettings.activeProvider.label}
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

		{#if zoomedChain}
			<ChainPopover
				chain={zoomedChain}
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

		<ConfirmDialog
			open={clearConfirmOpen}
			title="Clear canvas?"
			description="This removes all drawn strokes and capture groups from the current scratchpad."
			confirmLabel="Clear canvas"
			onConfirm={confirmClearCanvas}
			onCancel={() => (clearConfirmOpen = false)}
		/>

		{#if zoomedChain}
			<ChainPopover
				chain={zoomedChain}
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

		<ConfirmDialog
			open={clearAllConfirmOpen}
			title="Clear all browser data?"
			description="This deletes your saved canvas, captures, screenshots, cached OCR models, API keys, and preferences from this browser."
			confirmLabel="Clear all data"
			onConfirm={() => void confirmClearAllData()}
			onCancel={() => (clearAllConfirmOpen = false)}
		/>

		<CameraCaptureModal
			open={cameraOpen}
			onClose={() => (cameraOpen = false)}
			onCapture={controller.importImageBlob}
		/>
	{/snippet}
</WorkspaceShell>
