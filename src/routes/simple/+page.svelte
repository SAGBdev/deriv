<script module lang="ts">
	import { createLazyComponent, loadLazyWhen } from '#lib/ui/lazy-component.svelte.ts';

	const ocrSettingsPanel = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('#lib/components/ocr/OcrSettingsPanel.svelte')
			: Promise.reject(new Error('OcrSettingsPanel is client-only'))
	);
	const simpleCropModal = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('#lib/components/simple/SimpleCropModal.svelte')
			: Promise.reject(new Error('SimpleCropModal is client-only'))
	);
	const modalDialog = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('#lib/components/ui/ModalDialog.svelte')
			: Promise.reject(new Error('ModalDialog is client-only'))
	);
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import { focusTarget, provideFocusRegistry, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import SimpleComposer from '#lib/components/simple/SimpleComposer.svelte';
	import SimpleFeed from '#lib/components/simple/SimpleFeed.svelte';
	import SimpleHeader from '#lib/components/simple/SimpleHeader.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { SampleLoader } from '#lib/ocr/samples.svelte.ts';
	import type { SampleMathImage } from '#lib/ocr/samples.ts';
	import { getSharedOcrContext } from '#lib/ocr/runtime.svelte.ts';
	import { serializeModelSelection } from '#lib/ocr/selection.ts';
	import type { OcrModelSelection } from '#lib/ocr/types.ts';
	import { SimpleOcrController } from '#lib/simple/controller.svelte.ts';
	import type { NormalizedRect, SimpleCopyMode, SimpleTurn } from '#lib/simple/types.ts';
	import { createMediaIngestionHandlers } from '#lib/media/dom-input.ts';
	import { themeStore } from '#lib/theme.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';

	const focusRegistry = useFocusRegistry() ?? provideFocusRegistry();
	const ocr = getSharedOcrContext();
	const sampleLoader = new SampleLoader();

	const controller = new SimpleOcrController({
		recognizeWithModel: (input, override, options) =>
			ocr.runtime.recognize(input, override, options),
		getModelLabel: (override) => ocr.settings.getSelectionLabel(override),
		notify: (message, tone) => toastStore.show(message, { tone })
	});

	let settingsOpen = $state(false);
	let inspectedTurn = $state<SimpleTurn | null>(null);
	let isDragging = $state(false);

	const mediaIngestion = createMediaIngestionHandlers({
		trackDragDepth: true,
		preventDefaultOnEmptyDrop: true,
		onImage: (file) => controller.stageBlob(file),
		onDragStateChange: (active) => {
			isDragging = active;
		}
	});

	const activeModelValue = $derived(serializeModelSelection(ocr.settings.activeModelSelection));

	loadLazyWhen(
		ocrSettingsPanel,
		() => settingsOpen,
		() => {
			settingsOpen = false;
		},
		'Could not load OCR settings. Check your connection and try again.'
	);
	loadLazyWhen(
		simpleCropModal,
		() => controller.staged !== null,
		() => controller.cancelStaged(),
		'Could not load image preview. Check your connection and try again.'
	);
	loadLazyWhen(
		modalDialog,
		() => settingsOpen || inspectedTurn !== null,
		() => {
			settingsOpen = false;
			inspectedTurn = null;
		},
		'Could not load dialog. Check your connection and try again.'
	);

	onDestroy(() => {
		controller.dispose();
	});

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
		const wasBusy = sampleLoader.loadingSampleId !== null;
		const loaded = await sampleLoader.load(sample, (blob) => controller.stageBlob(blob));
		if (!loaded && !wasBusy) {
			toastStore.show('Could not load sample image', { tone: 'error' });
		}
	}
</script>

<svelte:window
	onpaste={mediaIngestion.handlePaste}
	ondragenter={mediaIngestion.handleDragEnter}
	ondragover={mediaIngestion.handleDragOver}
	ondragleave={mediaIngestion.handleDragLeave}
	ondrop={mediaIngestion.handleDrop}
/>

<svelte:head>
	<title>Deriv — Quick Math OCR</title>
	<meta
		name="description"
		content="Mobile-first quick math OCR mode: snap or upload an equation, optionally crop, and copy clean KaTeX-rendered LaTeX."
	/>
	<link rel="canonical" href="https://deriv.sagb.dev/simple" />
	<meta property="og:url" content="https://deriv.sagb.dev/simple" />
	<meta property="og:title" content="Deriv — Quick Math OCR" />
	<meta
		property="og:description"
		content="Snap or upload a math equation, optionally crop, and copy clean KaTeX-rendered LaTeX with in-browser ONNX, Ollama, or BYOK."
	/>
	<meta name="twitter:title" content="Deriv — Quick Math OCR" />
	<meta
		name="twitter:description"
		content="Snap or upload a math equation, optionally crop, and copy clean KaTeX-rendered LaTeX with in-browser ONNX, Ollama, or BYOK."
	/>
</svelte:head>

<div class="simple-shell" data-theme={themeStore.resolvedTheme}>
	<a class="ui-skip-link" href="#simple-main">Skip to feed</a>

	<SimpleHeader
		activeModelSummary={ocr.settings.activeModelSummary}
		activeModelCacheState={ocr.activeModelCacheState}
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
		modelOptions={ocr.modelOptions}
		activeModelCacheStatus={ocr.activeOnnxCacheStatus}
		loadingSampleId={sampleLoader.loadingSampleId}
		preloadTurnCard={controller.staged !== null}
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
		disabled={controller.isSubmitting}
		onPickFile={(file: File) => controller.stageBlob(file)}
	/>

	{#if isDragging}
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
			modelOptions={ocr.modelOptions}
			isSubmitting={controller.isSubmitting}
			fallbackFocus={[
				() => {
					const lastId = controller.turns.at(-1)?.id;
					return lastId ? focusRegistry.resolve('simple-turn-running-action', lastId) : null;
				},
				() => {
					const lastId = controller.turns.at(-1)?.id;
					return lastId ? focusRegistry.resolve('simple-turn-primary', lastId) : null;
				},
				() => {
					const lastId = controller.turns.at(-1)?.id;
					return lastId ? focusRegistry.resolve('simple-turn-thumb', lastId) : null;
				},
				focusTarget('simple-main')
			]}
			onCancel={controller.cancelStaged}
			onConfirm={(crop: NormalizedRect | null, modelOverride: OcrModelSelection | null) =>
				void controller.confirmStaged(crop, modelOverride)}
			onImageLoad={controller.setStagedDimensions}
			onImageError={controller.failStagedImage}
		/>
	{/if}

	{#if modalDialog.Component}
		{@const ModalDialog = modalDialog.Component}
		<ModalDialog
			open={settingsOpen && ocrSettingsPanel.Component !== null}
			onClose={() => (settingsOpen = false)}
			ariaLabel="OCR Settings"
			sheet
			class="simple-settings-dialog"
		>
			{#if settingsOpen && ocrSettingsPanel.Component}
				{@const OcrSettingsPanel = ocrSettingsPanel.Component}
				<OcrSettingsPanel
					settings={ocr.settings}
					cache={ocr.cache}
					onFlushCache={() => ocr.runtime.flushCache()}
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
					<header class="ui-panel-header">
						<span class="lightbox-meta">
							{inspectedTurn.input.width}×{inspectedTurn.input.height}
							{inspectedTurn.wasCropped ? '· Cropped' : ''}
						</span>
						<button
							type="button"
							class="ui-btn-icon lightbox-close"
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
	{/if}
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
		max-block-size: 86dvh;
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

	.lightbox-meta {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-variant);
	}

	.lightbox-close {
		inline-size: 2rem;
		block-size: 2rem;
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
