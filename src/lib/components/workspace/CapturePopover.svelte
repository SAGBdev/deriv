<script lang="ts">
	import {
		announceAssertive,
		announcePolite,
		clearAnnouncerThrottle
	} from '#lib/a11y/announcer.svelte.ts';
	import { parseModelSelection, serializeModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import OcrModelSelect from '#lib/components/ocr/OcrModelSelect.svelte';
	import MathPreview from '#lib/components/ui/MathPreview.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import CaptureActionBar from './CaptureActionBar.svelte';
	import type {
		CapturePopoverActions,
		CapturePopoverOcrContext,
		PopoverPresentation
	} from './contracts.ts';

	interface Props {
		group: CaptureGroup;
		presentation: PopoverPresentation;
		ocr: CapturePopoverOcrContext;
		isTransitioning?: boolean;
		copied?: boolean;
		captureIndex?: number;
		actions: CapturePopoverActions;
	}

	let {
		group,
		presentation,
		ocr,
		isTransitioning = false,
		copied = false,
		captureIndex,
		actions
	}: Props = $props();

	const uid = $props.id();
	const statusId = `${uid}-status`;
	const latexId = `${uid}-latex`;

	const isModal = $derived(presentation === 'modal');
	const selectedModelValue = $derived(serializeModelSelection(group.modelOverride));
	const isOverridden = $derived(group.modelOverride !== null);
	const captureTitle = $derived(captureIndex !== undefined ? `Capture ${captureIndex}` : 'Capture');
	const actionsLabel = $derived(
		captureIndex !== undefined ? `Capture ${captureIndex} actions` : 'Capture actions'
	);
	const formulaLabel = $derived(
		captureIndex !== undefined
			? `Rendered math formula for capture ${captureIndex}`
			: 'Rendered math formula'
	);
	const latexLabel = $derived(
		captureIndex !== undefined ? `LaTeX source for capture ${captureIndex}` : 'LaTeX source'
	);
	const modelAriaLabel = $derived(
		captureIndex !== undefined
			? `OCR model for capture ${captureIndex}`
			: 'OCR model for this capture'
	);
	const modalLabel = $derived(
		captureIndex !== undefined ? `Captured LaTeX result ${captureIndex}` : 'Captured LaTeX result'
	);
	const progressMessage = $derived(
		group.ocrProgress?.message ?? `Running ${ocr.activeProviderLabel}…`
	);

	let wasRecognizing = false;
	let lastAnnouncedError: string | null = null;

	$effect(() => {
		const recognizing = group.isRecognizing;
		const throttleKey = `ocr-progress:${group.id}`;
		if (recognizing) {
			announcePolite(progressMessage, { throttleKey, minIntervalMs: 1500 });
		} else if (wasRecognizing) {
			clearAnnouncerThrottle(throttleKey);
			if (!group.ocrError && group.latex.trim()) {
				announcePolite('OCR complete.');
			}
		}
		wasRecognizing = recognizing;
	});

	$effect(() => {
		const error = group.ocrError;
		if (error && error !== lastAnnouncedError) {
			announceAssertive(`OCR error: ${error}`);
		}
		lastAnnouncedError = error;
	});
</script>

{#snippet popoverContent()}
	{#if isModal}
		<div class="ui-btn-group modal-actions" role="group" aria-label={actionsLabel}>
			<CaptureActionBar
				mode="modal"
				isRecognizing={group.isRecognizing}
				canCopy={Boolean(group.latex.trim())}
				{copied}
				{captureIndex}
				{actions}
			/>
		</div>
	{:else}
		<div class="ui-panel-header docked-header">
			<span class="ui-label docked-title">{captureTitle}</span>
			<div class="docked-actions" role="group" aria-label={actionsLabel}>
				<CaptureActionBar
					mode="docked"
					isRecognizing={group.isRecognizing}
					canCopy={Boolean(group.latex.trim())}
					{copied}
					{captureIndex}
					{actions}
				/>
			</div>
		</div>
	{/if}
	<div class="popover-body">
		{#if group.isRecognizing}
			<div class="progress-wrap">
				<p id={statusId} class="status">
					{progressMessage}
				</p>
				{#if typeof group.ocrProgress?.progress === 'number'}
					<progress value={group.ocrProgress.progress} max="100" aria-labelledby={statusId}
					></progress>
				{/if}
			</div>
		{:else if group.ocrError}
			<p class="error" role="alert" aria-live="off">{group.ocrError}</p>
		{:else}
			<MathPreview latex={group.latex} label={formulaLabel} class="katex-box">
				{#snippet empty()}
					<span class="placeholder">Type LaTeX below to preview…</span>
				{/snippet}
			</MathPreview>

			<div class="latex-field">
				<label class="latex-label" for={latexId}>{latexLabel}</label>
				<textarea
					id={latexId}
					class="ui-input latex-input"
					placeholder="Edit LaTeX…"
					value={group.latex}
					oninput={(e) => actions.onLatexChange(e.currentTarget.value)}
					rows="2"
					spellcheck="false"></textarea>
			</div>
		{/if}

		<div class="popover-model-bar">
			<div class="model-picker-row">
				<span
					class={['ui-badge', 'model-scope-badge', { overridden: isOverridden }]}
					title={isOverridden
						? 'Overridden for this capture only (does not change global default)'
						: 'Using global default OCR model'}
				>
					{isOverridden ? 'This capture' : 'Global'}
				</span>
				<OcrModelSelect
					class={['model-select', { overridden: isOverridden }]}
					ariaLabel={modelAriaLabel}
					value={selectedModelValue}
					options={ocr.modelOptions}
					defaultLabel="Default ({ocr.globalModelSummary})"
					ondblclick={(e: MouseEvent) => e.stopPropagation()}
					onchange={(val: string) => actions.onChangeModel(parseModelSelection(val))}
				/>
			</div>
			{#if group.ocrNote}
				<span class="popover-note" title={group.ocrNote}>
					{group.ocrNote}
				</span>
			{/if}
		</div>
	</div>
{/snippet}

{#if isModal}
	<ModalDialog
		open={true}
		onClose={actions.onToggleZoom}
		ariaLabel={modalLabel}
		class="popover zoomed"
		viewTransitionName={isTransitioning ? 'capture-popover-zoom' : undefined}
		ondblclick={actions.onDblClick}
	>
		{@render popoverContent()}
	</ModalDialog>
{:else}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="popover docked"
		style:view-transition-name={isTransitioning ? 'capture-popover-zoom' : undefined}
		ondblclick={actions.onDblClick}
	>
		{@render popoverContent()}
	</div>
{/if}

<style>
	.popover {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		user-select: text;
	}

	:global(dialog.popover.zoomed) {
		box-sizing: border-box;
		width: 380px;
		max-width: calc(74vw - 32px);
		max-height: calc(74dvh - 32px);
		display: flex;
		flex-direction: column;
		user-select: text;
		transform: scale(1.35);
		overflow: visible;
	}

	.modal-actions {
		position: absolute;
		bottom: 10px;
		left: 50%;
		transform: translateX(-50%);
	}

	.popover-body {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-4);
		overflow-y: auto;
		flex: 1;
		min-height: 0;
	}

	:global(dialog.popover.zoomed) .popover-body {
		padding: 14px 14px 50px;
	}

	:global(::view-transition-group(capture-popover-zoom)) {
		z-index: var(--z-top);
		animation-duration: 220ms;
		animation-timing-function: cubic-bezier(0.2, 0, 0, 1);
	}

	.progress-wrap {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	progress {
		width: 100%;
		height: 6px;
		accent-color: var(--md-sys-color-primary);
	}

	.status {
		margin: 0;
		font-size: var(--text-base);
		color: var(--md-sys-color-on-surface-variant);
	}

	.error {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--md-sys-color-error);
		background: var(--md-sys-color-error-container);
		padding: 8px 10px;
		border-radius: var(--md-sys-shape-corner-small);
	}

	.popover-body :global(.katex-box) {
		display: flex;
		align-items: center;
		border-radius: var(--md-sys-shape-corner-medium);
		padding: var(--md-sys-space-4);
		min-height: 56px;
		background: var(--md-sys-color-surface-container-low);
	}

	.popover-body :global(.katex-box > *) {
		margin-inline: auto;
	}

	.placeholder {
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-subtle);
	}

	.latex-field {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
	}

	.latex-label {
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		color: var(--md-sys-color-on-surface-variant);
	}

	.latex-input {
		flex: 1;
		min-height: 56px;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		line-height: 1.5;
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		background: var(--md-sys-color-surface-container-high);
		resize: none;
	}

	.latex-input:focus {
		border-color: var(--md-sys-color-primary);
		background: var(--md-sys-color-surface-container);
	}

	.popover-model-bar {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1-5);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		padding-block-start: var(--md-sys-space-2);
	}

	.model-picker-row {
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		min-inline-size: 0;
	}

	.model-scope-badge {
		padding-block: 3px;
		padding-inline: 6px;
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface-subtle);
		border: 1px solid var(--md-sys-color-outline-variant);
	}

	.model-scope-badge.overridden {
		background: var(--md-sys-color-primary-container);
		color: var(--md-sys-color-primary);
		border-color: color-mix(in oklch, var(--md-sys-color-primary) 32%, transparent);
	}

	.model-picker-row :global(.model-select) {
		flex: 1;
		min-inline-size: 0;
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		background: var(--md-sys-color-surface-container-high);
	}

	.model-picker-row :global(.model-select:hover) {
		background: var(--md-sys-color-surface-container);
	}

	.model-picker-row :global(.model-select.overridden) {
		border-color: color-mix(in oklch, var(--md-sys-color-primary) 45%, transparent);
		background: var(--md-sys-color-surface-container);
	}

	.popover-note {
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.popover.docked {
		position: static;
		z-index: auto;
		width: 100%;
		max-width: none;
		border-radius: var(--md-sys-shape-corner-medium);
		border: 1px solid var(--md-sys-color-outline-variant);
		box-shadow: none;
		background: var(--md-sys-color-surface);
		overflow: hidden;
	}

	.docked-header {
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2-5);
		border-block-end: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container);
	}

	.docked-title {
		color: var(--md-sys-color-on-surface-variant);
	}

	.docked-actions {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}
</style>
