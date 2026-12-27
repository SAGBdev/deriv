<script lang="ts">
	import { untrack } from 'svelte';
	import { useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { restoreFocusAfterTick, type FocusCandidate } from '#lib/a11y/focus.ts';
	import OcrModelSelect from '#lib/components/ocr/OcrModelSelect.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import { parseModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import { CropInteractionController } from '#lib/simple/crop-controller.svelte.ts';
	import { MIN_CROP_FRACTION } from '#lib/simple/image.ts';
	import type { NormalizedRect, StagedImage } from '#lib/simple/types.ts';

	interface Props {
		staged: StagedImage | null;
		activeModelValue: string;
		modelOptions: readonly OcrModelOption[];
		isSubmitting?: boolean;
		fallbackFocus?: FocusCandidate | readonly FocusCandidate[];
		onCancel: () => void;
		onConfirm: (crop: NormalizedRect | null, modelOverride: OcrModelSelection | null) => void;
		onImageLoad?: (width: number, height: number) => void;
		onImageError?: () => void;
	}

	let {
		staged,
		activeModelValue,
		modelOptions,
		isSubmitting = false,
		fallbackFocus,
		onCancel,
		onConfirm,
		onImageLoad,
		onImageError
	}: Props = $props();

	let selectedModelValue = $derived.by(() => {
		void staged;
		return activeModelValue;
	});
	let cropBoxEl = $state<HTMLDivElement | null>(null);
	let selectRegionBtnEl = $state<HTMLButtonElement | null>(null);
	const focusRegistry = useFocusRegistry();

	const cropController = new CropInteractionController({
		onFocusCropBox: () => {
			void restoreFocusAfterTick([() => cropBoxEl], { registry: focusRegistry });
		},
		onFocusSelectButton: () => {
			void restoreFocusAfterTick([() => selectRegionBtnEl], { registry: focusRegistry });
		}
	});

	let prevStaged: StagedImage | null = null;
	$effect(() => {
		const current = staged;
		if (current !== prevStaged) {
			prevStaged = current;
			untrack(() => cropController.reset());
		}
	});

	function handleImageLoad(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		if (img.naturalWidth > 0 && img.naturalHeight > 0) {
			onImageLoad?.(img.naturalWidth, img.naturalHeight);
		}
		cropController.refreshSurfaceRect();
	}

	function handleImageError() {
		onImageError?.();
	}

	function handleConfirm() {
		if (!staged || isSubmitting) return;
		const parsed = parseModelSelection(selectedModelValue);
		onConfirm(cropController.crop, parsed);
	}

	const primaryLabel = $derived(
		isSubmitting
			? 'Preparing…'
			: cropController.hasSelection
				? 'Recognize selection'
				: 'Recognize full image'
	);
</script>

<ModalDialog
	open={staged !== null}
	onClose={() => {
		if (!isSubmitting) onCancel();
	}}
	{fallbackFocus}
	sheet
	class="crop-dialog"
>
	{#snippet children({ titleId })}
		{#if staged}
			<div class="crop-modal-body">
				<header class="ui-panel-header crop-header">
					<div class="crop-title-group">
						<h2 id={titleId}>Preview &amp; crop</h2>
						{#if staged.width > 0 && staged.height > 0}
							<span class="ui-badge dim-badge">{staged.width}×{staged.height}</span>
						{/if}
					</div>
					<button
						type="button"
						class="ui-btn-icon close-btn"
						onclick={onCancel}
						disabled={isSubmitting}
						aria-label="Close preview"
						title="Cancel (Esc)"
					>
						<Icon name="x" size={16} />
					</button>
				</header>

				<div class="crop-stage">
					<div
						class="crop-surface"
						role="group"
						aria-label="Image crop preview"
						{@attach cropController.attachSurface}
					>
						<img
							class="crop-image"
							src={staged.objectUrl}
							alt="Math formula preview"
							width={staged.width > 0 ? staged.width : undefined}
							height={staged.height > 0 ? staged.height : undefined}
							draggable="false"
							onload={handleImageLoad}
							onerror={handleImageError}
						/>

						{#if cropController.crop}
							{@const crop = cropController.crop}
							<svg
								class="crop-scrim"
								viewBox="0 0 100 100"
								preserveAspectRatio="none"
								aria-hidden="true"
							>
								<path fill-rule="evenodd" d={cropController.scrimPath} />
							</svg>

							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
							<div
								bind:this={cropBoxEl}
								class="crop-box"
								role="group"
								tabindex="0"
								aria-label="Crop selection. Use arrow keys to move, Shift plus arrow keys for larger steps, or Tab to resize handles."
								style:inset-inline-start="{crop.x * 100}%"
								style:inset-block-start="{crop.y * 100}%"
								style:inline-size="{crop.width * 100}%"
								style:block-size="{crop.height * 100}%"
								onkeydown={cropController.handleCropBoxKeyDown}
							>
								<button
									type="button"
									class="crop-handle nw"
									aria-label="Resize top-left corner"
									onpointerdown={(e) => cropController.startInteraction('nw', e)}
									onkeydown={(e) => cropController.handleCornerKeyDown('nw', e)}
								></button>
								<button
									type="button"
									class="crop-handle ne"
									aria-label="Resize top-right corner"
									onpointerdown={(e) => cropController.startInteraction('ne', e)}
									onkeydown={(e) => cropController.handleCornerKeyDown('ne', e)}
								></button>
								<button
									type="button"
									class="crop-handle sw"
									aria-label="Resize bottom-left corner"
									onpointerdown={(e) => cropController.startInteraction('sw', e)}
									onkeydown={(e) => cropController.handleCornerKeyDown('sw', e)}
								></button>
								<button
									type="button"
									class="crop-handle se"
									aria-label="Resize bottom-right corner"
									onpointerdown={(e) => cropController.startInteraction('se', e)}
									onkeydown={(e) => cropController.handleCornerKeyDown('se', e)}
								></button>
							</div>
						{/if}
					</div>
				</div>

				<div class="crop-status-row">
					{#if cropController.hasSelection}
						<span class="crop-hint">
							<Icon name="crop" size={14} />
							<span>
								Area selected · {cropController.cropWidthPct}% × {cropController.cropHeightPct}%
							</span>
						</span>
						<div class="crop-toolbar-actions">
							<button
								type="button"
								class="ui-btn ui-btn-sm reset-btn"
								onclick={() => cropController.selectCenterCrop(false)}
							>
								<span>Center 80%</span>
							</button>
							<button
								type="button"
								class="ui-btn ui-btn-sm reset-btn"
								onclick={() => cropController.clearCrop(true)}
							>
								<Icon name="rotate-ccw" size={13} />
								<span>Full image</span>
							</button>
						</div>
					{:else}
						<span class="crop-hint">Drag on image or use crop controls, or send full image.</span>
						<button
							bind:this={selectRegionBtnEl}
							type="button"
							class="ui-btn ui-btn-sm reset-btn"
							onclick={() => cropController.selectCenterCrop(true)}
						>
							<Icon name="crop" size={13} />
							<span>Select crop region</span>
						</button>
					{/if}
				</div>

				{#if cropController.hasSelection && cropController.crop}
					<div class="crop-adjust-row" role="group" aria-label="Crop bounds in percent">
						<label class="ui-field crop-field">
							<span>Left %</span>
							<input
								class="ui-input"
								type="number"
								min="0"
								max={Math.round((1 - MIN_CROP_FRACTION) * 100)}
								step="1"
								value={cropController.cropLeftPct}
								oninput={(e) => cropController.handleEdgePercentInput('x', e)}
							/>
						</label>
						<label class="ui-field crop-field">
							<span>Top %</span>
							<input
								class="ui-input"
								type="number"
								min="0"
								max={Math.round((1 - MIN_CROP_FRACTION) * 100)}
								step="1"
								value={cropController.cropTopPct}
								oninput={(e) => cropController.handleEdgePercentInput('y', e)}
							/>
						</label>
						<label class="ui-field crop-field">
							<span>Width %</span>
							<input
								class="ui-input"
								type="number"
								min={Math.round(MIN_CROP_FRACTION * 100)}
								max={100 - cropController.cropLeftPct}
								step="1"
								value={cropController.cropWidthPct}
								oninput={(e) => cropController.handleEdgePercentInput('width', e)}
							/>
						</label>
						<label class="ui-field crop-field">
							<span>Height %</span>
							<input
								class="ui-input"
								type="number"
								min={Math.round(MIN_CROP_FRACTION * 100)}
								max={100 - cropController.cropTopPct}
								step="1"
								value={cropController.cropHeightPct}
								oninput={(e) => cropController.handleEdgePercentInput('height', e)}
							/>
						</label>
					</div>
				{/if}

				<footer class="crop-footer">
					<OcrModelSelect
						class="crop-model-select"
						ariaLabel="Model for this image"
						value={selectedModelValue}
						options={modelOptions}
						onchange={(val: string) => (selectedModelValue = val)}
					/>

					<div class="ui-actions">
						<button
							type="button"
							class="ui-btn secondary-btn"
							onclick={onCancel}
							disabled={isSubmitting}
						>
							Cancel
						</button>
						<button
							type="button"
							class="ui-btn ui-btn-primary primary-btn"
							onclick={handleConfirm}
							disabled={isSubmitting}
						>
							<Icon name="send" size={15} />
							<span>{primaryLabel}</span>
						</button>
					</div>
				</footer>
			</div>
		{/if}
	{/snippet}
</ModalDialog>

<style>
	:global(dialog.crop-dialog) {
		inline-size: min(100vw, 38rem);
		max-block-size: 94dvh;
	}

	@media (min-width: 40rem) {
		:global(dialog.crop-dialog) {
			inline-size: min(92vw, 38rem);
		}
	}

	.crop-modal-body {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		min-block-size: 0;
		max-block-size: 100%;
		overflow-y: auto;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-4);
		padding-block-end: max(var(--md-sys-space-4), env(safe-area-inset-bottom));
	}

	.crop-header {
		flex-shrink: 0;
	}

	.crop-title-group {
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-2);
	}

	.crop-header h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: var(--leading-tight);
	}

	.dim-badge {
		font-family: var(--font-mono);
		font-weight: 400;
		color: var(--md-sys-color-on-surface-subtle);
		padding-inline: var(--md-sys-space-1-5);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface-container-high);
	}

	.crop-stage {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		place-items: center;
		padding: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface);
		border: 1px solid var(--md-sys-color-outline-variant);
		overflow: hidden;
		min-block-size: 10rem;
		flex-shrink: 0;
	}

	.crop-surface {
		position: relative;
		display: inline-block;
		line-height: 0;
		min-inline-size: 0;
		max-inline-size: 100%;
		overflow: hidden;
		border-radius: var(--md-sys-shape-corner-extra-small);
		touch-action: none;
		user-select: none;
		cursor: crosshair;
	}

	.crop-image {
		display: block;
		max-inline-size: 100%;
		max-block-size: 52dvh;
		inline-size: auto;
		block-size: auto;
		object-fit: contain;
		pointer-events: none;
	}

	.crop-scrim {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		pointer-events: none;
		fill: var(--md-sys-color-scrim);
	}

	.crop-box {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid var(--md-sys-color-secondary);
		cursor: move;
	}

	/* 44x44px touch-friendly corner resize handles */
	.crop-handle {
		position: absolute;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		padding: 0;
		border: 0;
		background: transparent;
		display: grid;
		place-items: center;
		touch-action: none;
	}

	.crop-handle::after {
		content: '';
		inline-size: 0.75rem;
		block-size: 0.75rem;
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-surface-container);
		border: 2px solid var(--md-sys-color-secondary);
		box-shadow: var(--md-sys-elevation-level2);
	}

	.crop-handle:focus-visible {
		outline: none;
		box-shadow: none;
	}

	.crop-handle:focus-visible::after {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 2px;
	}

	.crop-handle.nw {
		inset-inline-start: 0;
		inset-block-start: 0;
		transform: translate(-50%, -50%);
		cursor: nwse-resize;
	}

	.crop-handle.ne {
		inset-inline-end: 0;
		inset-block-start: 0;
		transform: translate(50%, -50%);
		cursor: nesw-resize;
	}

	.crop-handle.sw {
		inset-inline-start: 0;
		inset-block-end: 0;
		transform: translate(-50%, 50%);
		cursor: nesw-resize;
	}

	.crop-handle.se {
		inset-inline-end: 0;
		inset-block-end: 0;
		transform: translate(50%, 50%);
		cursor: nwse-resize;
	}

	.crop-status-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		min-block-size: 1.75rem;
		flex-shrink: 0;
	}

	.crop-toolbar-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1-5);
	}

	.crop-adjust-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--md-sys-space-2);
		flex-shrink: 0;
	}

	.crop-field {
		gap: var(--md-sys-space-0-5);
	}

	.crop-field input {
		min-block-size: 2rem;
		padding-inline: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-1);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}

	.crop-hint {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-variant);
	}

	.reset-btn {
		gap: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
	}

	.crop-footer {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-2);
		flex-shrink: 0;
	}

	.crop-footer :global(.crop-model-select) {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 2.375rem;
		padding-inline: var(--md-sys-space-2-5);
	}

	.primary-btn,
	.secondary-btn {
		min-block-size: 2.625rem;
		padding-inline: var(--md-sys-space-3-5);
	}

	.secondary-btn {
		background: var(--md-sys-color-surface-container-high);
	}

	.secondary-btn:hover:not(:disabled) {
		background: var(--md-sys-color-surface);
	}

	.primary-btn {
		flex: 1 1 auto;
	}

	@media (min-width: 30rem) {
		.crop-adjust-row {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	@media (min-width: 36rem) {
		.crop-footer {
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
		}

		.crop-footer :global(.crop-model-select) {
			max-inline-size: 13.5rem;
		}

		.primary-btn {
			flex: 0 0 auto;
		}
	}
</style>
