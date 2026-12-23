<script module lang="ts">
	import { createLazyComponent } from '#lib/ui/lazy-component.svelte.ts';

	const ocrSettingsPanel = createLazyComponent(
		() => import('#lib/components/ocr/OcrSettingsPanel.svelte')
	);
	const simpleCropModal = createLazyComponent(
		() => import('#lib/components/simple/SimpleCropModal.svelte')
	);
	const cameraCaptureModal = createLazyComponent(
		() => import('#lib/components/workspace/CameraCaptureModal.svelte')
	);
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import SimpleComposer from '#lib/components/simple/SimpleComposer.svelte';
	import SimpleFeed from '#lib/components/simple/SimpleFeed.svelte';
	import SimpleHeader from '#lib/components/simple/SimpleHeader.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';
	import { fetchSampleMathBlob, type SampleMathImage } from '#lib/ocr/samples.ts';
	import { getSharedOcrSettingsStore, serializeModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelSelection } from '#lib/ocr/types.ts';
	import { SimpleOcrController } from '#lib/simple/controller.svelte.ts';
	import type { NormalizedRect, SimpleCopyMode, SimpleTurn } from '#lib/simple/types.ts';
	import {
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';
	import { ToastStore } from '#lib/ui/toast.svelte.ts';

	const ocrSettings = getSharedOcrSettingsStore();

	const controller = new SimpleOcrController({
		recognizeWithModel: (input, override, options) =>
			ocrSettings.recognize(input, override, options),
		getModelLabel: (override) => ocrSettings.getSelectionLabel(override)
	});

	let themePref = $state<ThemePreference>(loadThemePreference());
	let systemPrefersDark = $state(
		typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
	);
	let settingsOpen = $state(false);
	let cameraOpen = $state(false);
	let inspectedTurn = $state<SimpleTurn | null>(null);
	let dragDepth = $state(0);

	const resolvedTheme = $derived(resolveTheme(themePref, systemPrefersDark));
	const themeLabel = $derived(
		themePref === 'system' ? 'System' : themePref === 'light' ? 'Light' : 'Dark'
	);

	const loadErrorToast = new ToastStore();
	const activeModelValue = $derived(serializeModelSelection(ocrSettings.activeModelSelection));
	const activeToast = $derived(
		loadErrorToast.message ?? controller.toastMessage ?? ocrSettings.cacheToast
	);

	$effect(() => {
		if (!settingsOpen || ocrSettingsPanel.Component) return;
		let cancelled = false;
		void ocrSettingsPanel.load().catch(() => {
			if (cancelled) return;
			settingsOpen = false;
			loadErrorToast.show('Could not load OCR settings. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (controller.staged === null || simpleCropModal.Component) return;
		let cancelled = false;
		void simpleCropModal.load().catch(() => {
			if (cancelled) return;
			controller.cancelStaged();
			loadErrorToast.show('Could not load image preview. Check your connection and try again.');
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
		if (typeof document !== 'undefined') {
			document.documentElement.dataset.theme = resolvedTheme;
		}
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const onThemeChange = (e: MediaQueryListEvent) => {
			systemPrefersDark = e.matches;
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
	}

	function handlePaste(event: ClipboardEvent) {
		const items = event.clipboardData?.items;
		if (!items) return;
		for (const item of items) {
			if (item.type.startsWith('image/')) {
				const file = item.getAsFile();
				if (file) {
					event.preventDefault();
					void controller.stageBlob(file, file.name);
					return;
				}
			}
		}
	}

	function handleDragEnter(event: DragEvent) {
		if (event.dataTransfer?.types?.includes('Files')) {
			event.preventDefault();
			dragDepth += 1;
		}
	}

	function handleDragOver(event: DragEvent) {
		if (event.dataTransfer?.types?.includes('Files')) {
			event.preventDefault();
			if (event.dataTransfer) {
				event.dataTransfer.dropEffect = 'copy';
			}
		}
	}

	function handleDragLeave() {
		dragDepth = Math.max(0, dragDepth - 1);
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		dragDepth = 0;
		const files = event.dataTransfer?.files;
		if (!files) return;
		for (const file of files) {
			if (file.type.startsWith('image/')) {
				void controller.stageBlob(file, file.name);
				return;
			}
		}
	}

	function handleDeleteTurn(turnId: string) {
		if (inspectedTurn?.id === turnId) {
			inspectedTurn = null;
		}
		controller.deleteTurn(turnId);
	}

	function handleClear() {
		inspectedTurn = null;
		controller.clear();
	}

	async function handleTrySample(sample: SampleMathImage) {
		try {
			const blob = await fetchSampleMathBlob(sample);
			await controller.stageBlob(blob, sample.fileName);
		} catch {
			// Ignore fetch failure; user can still pick or paste an image
		}
	}
</script>

<svelte:window
	onpaste={handlePaste}
	ondragenter={handleDragEnter}
	ondragover={handleDragOver}
	ondragleave={handleDragLeave}
	ondrop={handleDrop}
/>

<svelte:head>
	<title>Deriv — Quick Math OCR</title>
	<meta
		name="description"
		content="Mobile-first quick math OCR mode: snap or upload an equation, optionally crop, and copy clean KaTeX-rendered LaTeX."
	/>
</svelte:head>

<div class="simple-shell" data-theme={resolvedTheme}>
	<a class="skip-link" href="#simple-main">Skip to feed</a>

	<SimpleHeader
		activeModelSummary={ocrSettings.activeModelSummary}
		activeModelCacheState={ocrSettings.activeModelCacheState}
		{settingsOpen}
		{themePref}
		{themeLabel}
		hasTurns={controller.turns.length > 0}
		onOpenSettings={() => (settingsOpen = !settingsOpen)}
		onCycleTheme={cycleTheme}
		onClear={handleClear}
	/>

	<SimpleFeed
		turns={controller.turns}
		{activeModelValue}
		modelOptions={ocrSettings.modelOptions}
		activeModelCacheStatus={ocrSettings.activeOnnxCacheStatus}
		onInspectImage={(turn: SimpleTurn) => (inspectedTurn = turn)}
		onCancel={controller.cancelTurn}
		onUpdateLatex={controller.updateLatex}
		onCopy={(turnId: string, mode: SimpleCopyMode) => void controller.copyTurn(turnId, mode)}
		onRerun={controller.rerunTurn}
		onDelete={handleDeleteTurn}
		onOpenSettings={() => (settingsOpen = true)}
		onTrySample={(sample: SampleMathImage) => void handleTrySample(sample)}
		onLoadError={(message: string) => loadErrorToast.show(message)}
	/>

	<SimpleComposer
		disabled={controller.isStaging || controller.isSubmitting}
		onPickFile={(file: File) => void controller.stageBlob(file, file.name)}
		onOpenDesktopCamera={() => (cameraOpen = true)}
	/>

	{#if dragDepth > 0}
		<div class="drop-overlay" aria-hidden="true">
			<div class="drop-card">
				<Icon name="image-plus" size={28} />
				<span>Drop math image to preview</span>
			</div>
		</div>
	{/if}

	<Toast message={activeToast} />

	{#if controller.staged !== null && simpleCropModal.Component}
		{@const SimpleCropModal = simpleCropModal.Component}
		<SimpleCropModal
			staged={controller.staged}
			{activeModelValue}
			modelOptions={ocrSettings.modelOptions}
			isSubmitting={controller.isSubmitting}
			onCancel={controller.cancelStaged}
			onConfirm={(crop: NormalizedRect | null, modelOverride: OcrModelSelection | null) =>
				void controller.confirmStaged(crop, modelOverride)}
			onImageLoad={controller.setStagedDimensions}
			onImageError={controller.failStagedImage}
		/>
	{/if}

	{#if cameraOpen && cameraCaptureModal.Component}
		{@const CameraCaptureModal = cameraCaptureModal.Component}
		<CameraCaptureModal
			open={cameraOpen}
			onClose={() => (cameraOpen = false)}
			onCapture={(blob: Blob) => controller.stageBlob(blob, 'camera.png')}
		/>
	{/if}

	<ModalDialog
		open={settingsOpen && ocrSettingsPanel.Component !== null}
		onClose={() => (settingsOpen = false)}
		ariaLabel="OCR Settings"
		class="simple-settings-dialog"
	>
		{#if settingsOpen && ocrSettingsPanel.Component}
			{@const OcrSettingsPanel = ocrSettingsPanel.Component}
			<OcrSettingsPanel
				settings={ocrSettings}
				docked={true}
				onClose={() => (settingsOpen = false)}
			/>
		{/if}
	</ModalDialog>

	<ModalDialog
		open={inspectedTurn !== null}
		onClose={() => (inspectedTurn = null)}
		ariaLabel="Full-size math image"
		class="lightbox-dialog"
	>
		{#if inspectedTurn}
			<div class="lightbox-body">
				<header class="lightbox-header">
					<span class="lightbox-meta">
						{inspectedTurn.input.width}×{inspectedTurn.input.height}
						{inspectedTurn.wasCropped ? '· Cropped' : ''}
					</span>
					<button
						type="button"
						class="lightbox-close"
						onclick={() => (inspectedTurn = null)}
						aria-label="Close image preview"
					>
						<Icon name="x" size={16} />
					</button>
				</header>
				<div class="lightbox-stage">
					<img
						class="lightbox-img"
						src={inspectedTurn.imageUrl}
						alt="Full-size math formula"
						width={inspectedTurn.input.width}
						height={inspectedTurn.input.height}
					/>
				</div>
			</div>
		{/if}
	</ModalDialog>
</div>

<style>
	.simple-shell {
		position: relative;
		box-sizing: border-box;
		block-size: 100dvh;
		display: flex;
		flex-direction: column;
		background: var(--color-bg);
		color: var(--color-fg);
		overflow: hidden;
	}

	.skip-link {
		position: fixed;
		inset-block-start: var(--space-3);
		inset-inline-start: var(--space-3);
		z-index: 100;
		padding-inline: var(--space-3);
		padding-block: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		text-decoration: none;
		transform: translateY(-200%);
	}

	.skip-link:focus-visible {
		transform: translateY(0);
	}

	.drop-overlay {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: grid;
		place-items: center;
		background: var(--color-backdrop);
		backdrop-filter: blur(4px);
		pointer-events: none;
	}

	.drop-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-4);
		border-radius: var(--radius-sheet);
		border: 2px dashed var(--color-info);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-base);
		font-weight: 500;
		box-shadow: var(--shadow-popover);
	}

	:global(dialog.simple-settings-dialog) {
		inline-size: min(100vw, 28rem);
		max-inline-size: 100vw;
		max-block-size: 86dvh;
		margin-block-end: 0;
		border-end-start-radius: 0;
		border-end-end-radius: 0;
		border-start-start-radius: var(--radius-sheet);
		border-start-end-radius: var(--radius-sheet);
	}

	@media (min-width: 40rem) {
		:global(dialog.simple-settings-dialog) {
			margin: auto;
			border-radius: var(--radius-lg);
		}
	}

	:global(dialog.lightbox-dialog) {
		inline-size: min(94vw, 48rem);
		max-block-size: 90dvh;
	}

	.lightbox-body {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		min-block-size: 0;
		gap: var(--space-2);
		padding: var(--space-3);
	}

	.lightbox-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.lightbox-meta {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.lightbox-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 2rem;
		block-size: 2rem;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.lightbox-close:hover {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.lightbox-stage {
		display: grid;
		place-items: center;
		overflow: auto;
		max-block-size: 76dvh;
		border-radius: var(--radius-md);
		background: var(--color-bg);
	}

	.lightbox-img {
		display: block;
		max-inline-size: 100%;
		max-block-size: 74dvh;
		inline-size: auto;
		block-size: auto;
		object-fit: contain;
	}
</style>
