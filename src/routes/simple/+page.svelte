<script module lang="ts">
	import { createLazyComponent } from '#lib/ui/lazy-component.svelte.ts';

	const ocrSettingsPanel = createLazyComponent(
		() => import('#lib/components/ocr/OcrSettingsPanel.svelte')
	);
	const simpleCropModal = createLazyComponent(
		() => import('#lib/components/simple/SimpleCropModal.svelte')
	);
	const cameraCaptureModal = createLazyComponent(
		() => import('#lib/components/shared/CameraCaptureModal.svelte')
	);
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import SimpleComposer from '#lib/components/simple/SimpleComposer.svelte';
	import SimpleFeed from '#lib/components/simple/SimpleFeed.svelte';
	import SimpleHeader from '#lib/components/simple/SimpleHeader.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import { SampleLoader } from '#lib/ocr/samples.svelte.ts';
	import type { SampleMathImage } from '#lib/ocr/samples.ts';
	import { getSharedOcrSettingsStore, serializeModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelSelection } from '#lib/ocr/types.ts';
	import { SimpleOcrController } from '#lib/simple/controller.svelte.ts';
	import type { NormalizedRect, SimpleCopyMode, SimpleTurn } from '#lib/simple/types.ts';
	import { themeStore } from '#lib/theme.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';

	const ocrSettings = getSharedOcrSettingsStore();
	const sampleLoader = new SampleLoader();

	const controller = new SimpleOcrController({
		recognizeWithModel: (input, override, options) =>
			ocrSettings.recognize(input, override, options),
		getModelLabel: (override) => ocrSettings.getSelectionLabel(override)
	});

	let settingsOpen = $state(false);
	let cameraOpen = $state(false);
	let inspectedTurn = $state<SimpleTurn | null>(null);
	let dragDepth = $state(0);

	const activeModelValue = $derived(serializeModelSelection(ocrSettings.activeModelSelection));

	$effect(() => {
		if (!settingsOpen || ocrSettingsPanel.Component) return;
		let cancelled = false;
		void ocrSettingsPanel.load().catch(() => {
			if (cancelled) return;
			settingsOpen = false;
			toastStore.show('Could not load OCR settings. Check your connection and try again.');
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
			toastStore.show('Could not load image preview. Check your connection and try again.');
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
			toastStore.show('Could not load camera capture. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	onDestroy(() => {
		controller.dispose();
	});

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

	function handleTrySample(sample: SampleMathImage) {
		void sampleLoader.load(sample, (blob, s) => controller.stageBlob(blob, s.fileName));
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

<div class="simple-shell" data-theme={themeStore.resolvedTheme}>
	<a class="skip-link" href="#simple-main">Skip to feed</a>

	<SimpleHeader
		activeModelSummary={ocrSettings.activeModelSummary}
		activeModelCacheState={ocrSettings.activeModelCacheState}
		{settingsOpen}
		themePref={themeStore.themePref}
		themeLabel={themeStore.themeLabel}
		hasTurns={controller.turns.length > 0}
		onOpenSettings={() => (settingsOpen = !settingsOpen)}
		onCycleTheme={() => themeStore.cycle()}
		onClear={handleClear}
	/>

	<SimpleFeed
		turns={controller.turns}
		{activeModelValue}
		modelOptions={ocrSettings.modelOptions}
		activeModelCacheStatus={ocrSettings.activeOnnxCacheStatus}
		loadingSampleId={sampleLoader.loadingSampleId}
		onInspectImage={(turn: SimpleTurn) => (inspectedTurn = turn)}
		onCancel={controller.cancelTurn}
		onUpdateLatex={controller.updateLatex}
		onCopy={(turnId: string, mode: SimpleCopyMode) => void controller.copyTurn(turnId, mode)}
		onRerun={controller.rerunTurn}
		onDelete={handleDeleteTurn}
		onOpenSettings={() => (settingsOpen = true)}
		onTrySample={handleTrySample}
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

	{#if controller.staged !== null && simpleCropModal.Component}
		{@const SimpleCropModal = simpleCropModal.Component}
		<SimpleCropModal
			staged={controller.staged}
			{activeModelValue}
			modelOptions={ocrSettings.modelOptions}
			isSubmitting={controller.isSubmitting}
			fallbackFocus={[
				'.turn-exchange:last-of-type .running-actions .action-btn',
				'.turn-exchange:last-of-type .action-btn.primary',
				'.turn-exchange:last-of-type .thumb-btn',
				'#simple-main'
			]}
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
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		overflow: hidden;
	}

	.skip-link {
		position: fixed;
		inset-block-start: var(--md-sys-space-3);
		inset-inline-start: var(--md-sys-space-3);
		z-index: var(--z-top);
		padding-inline: var(--md-sys-space-3);
		padding-block: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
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
		z-index: var(--z-drop-overlay);
		display: grid;
		place-items: center;
		background: var(--md-sys-color-scrim);
		backdrop-filter: blur(4px);
		pointer-events: none;
	}

	.drop-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--md-sys-space-2);
		padding: var(--md-sys-space-4);
		border-radius: var(--md-sys-shape-corner-large);
		border: 2px dashed var(--md-sys-color-secondary);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-base);
		font-weight: 500;
		box-shadow: var(--md-sys-elevation-level2);
	}

	:global(dialog.simple-settings-dialog) {
		inline-size: min(100vw, 28rem);
		max-inline-size: 100vw;
		max-block-size: 86dvh;
		margin-block-end: 0;
		border-end-start-radius: 0;
		border-end-end-radius: 0;
		border-start-start-radius: var(--md-sys-shape-corner-large);
		border-start-end-radius: var(--md-sys-shape-corner-large);
	}

	@media (min-width: 40rem) {
		:global(dialog.simple-settings-dialog) {
			margin: auto;
			border-radius: var(--md-sys-shape-corner-medium);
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
		gap: var(--md-sys-space-2);
		padding: var(--md-sys-space-3);
	}

	.lightbox-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
	}

	.lightbox-meta {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-variant);
	}

	.lightbox-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 2rem;
		block-size: 2rem;
		border: 1px solid transparent;
		border-radius: var(--md-sys-shape-corner-small);
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		cursor: pointer;
	}

	.lightbox-close:hover {
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
	}

	.lightbox-stage {
		display: grid;
		place-items: center;
		overflow: auto;
		max-block-size: 76dvh;
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface);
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
