<script lang="ts">
	import {
		announceAssertive,
		announcePolite,
		clearAnnouncerThrottle
	} from '#lib/a11y/announcer.svelte.ts';
	import { useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { parseModelSelection, serializeModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import OcrModelSelect from '#lib/components/ocr/OcrModelSelect.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import MathPreview from '#lib/components/ui/MathPreview.svelte';
	import CaptureActionBar from './CaptureActionBar.svelte';
	import type {
		CapturePopoverActions,
		CapturePopoverOcrContext,
		CaptureReorderControls
	} from './contracts.ts';

	interface Props {
		group: CaptureGroup;
		ocr: CapturePopoverOcrContext;
		copied?: boolean;
		captureIndex?: number;
		reorder?: CaptureReorderControls;
		actions: CapturePopoverActions;
	}

	let { group, ocr, copied = false, captureIndex, reorder, actions }: Props = $props();

	const focusRegistry = useFocusRegistry();

	const uid = $props.id();
	const statusId = `${uid}-status`;
	const latexId = `${uid}-latex`;
	const latexErrorId = `${uid}-latex-error`;
	let latexParseError = $state<string | null>(null);

	const committedModelValue = $derived(serializeModelSelection(group.modelOverride));
	let pendingModelValue = $derived.by<string | null>(() => {
		void group.id;
		void committedModelValue;
		return null;
	});
	const selectedModelValue = $derived(pendingModelValue ?? committedModelValue);
	const hasPendingModel = $derived(pendingModelValue !== null);
	const isOverridden = $derived(group.modelOverride !== null);
	const captureTitle = $derived(captureIndex !== undefined ? `Capture ${captureIndex}` : 'Capture');
	const actionsLabel = $derived(
		captureIndex !== undefined ? `Capture ${captureIndex} actions` : 'Capture actions'
	);
	const moveUpAriaLabel = $derived(
		captureIndex !== undefined ? `Move capture ${captureIndex} up` : 'Move capture up'
	);
	const moveDownAriaLabel = $derived(
		captureIndex !== undefined ? `Move capture ${captureIndex} down` : 'Move capture down'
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
	const modelRerunAriaLabel = $derived(
		captureIndex !== undefined
			? `Re-run OCR for capture ${captureIndex} with selected model`
			: 'Re-run OCR with selected model'
	);
	const progressMessage = $derived(
		group.ocrProgress?.message ?? `Running ${ocr.activeProviderLabel}…`
	);

	let wasRecognizing = false;
	let lastAnnouncedError: string | null = null;

	function handleModelChange(nextValue: string) {
		pendingModelValue = nextValue === committedModelValue ? null : nextValue;
	}

	function handleRerun() {
		const nextModelValue = pendingModelValue;
		pendingModelValue = null;
		if (nextModelValue !== null) {
			actions.onChangeModel(parseModelSelection(nextModelValue));
		}
		actions.onRerun();
	}

	function handleReorderKeydown(e: KeyboardEvent) {
		if (!reorder) return;
		if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		e.stopPropagation();
		const direction = e.key === 'ArrowUp' ? 'up' : 'down';
		if (direction === 'up' && reorder.isFirst) return;
		if (direction === 'down' && reorder.isLast) return;
		reorder.onMove(direction, 'keyboard');
	}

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

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="popover docked" ondblclick={actions.onDblClick} onkeydown={handleReorderKeydown}>
	<div class="ui-panel-header docked-header">
		<span class="ui-label docked-title">{captureTitle}</span>
		<div class="docked-actions" role="group" aria-label={actionsLabel}>
			{#if reorder}
				<button
					type="button"
					class="ui-btn-icon ui-btn-icon-sm reorder-btn"
					{@attach focusRegistry?.attach('capture-move-up', group.id)}
					onclick={() => reorder.onMove('up', 'button')}
					disabled={reorder.isFirst}
					aria-label={moveUpAriaLabel}
					title="Move up (Alt+↑)"
				>
					<Icon name="arrow-up" size={13} />
				</button>
				<button
					type="button"
					class="ui-btn-icon ui-btn-icon-sm reorder-btn"
					{@attach focusRegistry?.attach('capture-move-down', group.id)}
					onclick={() => reorder.onMove('down', 'button')}
					disabled={reorder.isLast}
					aria-label={moveDownAriaLabel}
					title="Move down (Alt+↓)"
				>
					<Icon name="arrow-down" size={13} />
				</button>
			{/if}
			<CaptureActionBar
				mode="docked"
				isRecognizing={group.isRecognizing}
				canCopy={Boolean(group.latex.trim())}
				{copied}
				{captureIndex}
				actions={{ ...actions, onRerun: handleRerun }}
			/>
		</div>
	</div>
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
			<MathPreview
				latex={group.latex}
				label={formulaLabel}
				class="katex-box"
				errorId={latexErrorId}
				onErrorChange={(err: string | null) => {
					latexParseError = err;
				}}
			>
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
					aria-invalid={latexParseError ? 'true' : undefined}
					aria-describedby={latexParseError ? latexErrorId : undefined}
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
					onchange={handleModelChange}
				/>
				<button
					type="button"
					class={['ui-btn', 'ui-btn-sm', 'model-rerun-btn', { pending: hasPendingModel }]}
					onclick={handleRerun}
					disabled={group.isRecognizing}
					aria-label={modelRerunAriaLabel}
					title={hasPendingModel ? 'Apply selected model and re-run OCR' : 'Re-run OCR'}
				>
					<Icon name="refresh-cw" size={14} class={group.isRecognizing ? 'ui-spin' : ''} />
					<span>Re-run</span>
				</button>
			</div>
			{#if group.ocrNote}
				<span class="popover-note" title={group.ocrNote}>
					{group.ocrNote}
				</span>
			{/if}
		</div>
	</div>
</div>

<style>
	.popover {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		user-select: text;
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

	.model-rerun-btn {
		flex-shrink: 0;
		min-block-size: 2rem;
	}

	.model-rerun-btn.pending {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	.model-rerun-btn.pending:hover:not(:disabled) {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
		opacity: 0.9;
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
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.docked-actions {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		flex-shrink: 0;
	}

	.docked-actions :global(.ui-btn-icon) {
		inline-size: 1.5rem;
		block-size: 1.5rem;
	}
</style>
