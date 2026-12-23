<script lang="ts">
	import {
		announceAssertive,
		announcePolite,
		clearAnnouncerThrottle
	} from '#lib/a11y/announcer.svelte.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import { parseModelSelection, serializeModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import {
		computePopoverLayout,
		isKatexLoaded,
		loadKatex,
		renderKatexSync
	} from '#lib/workspace/popover-layout.ts';
	import type { CaptureGroup, WorkspaceMode } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';

	interface Props {
		group: CaptureGroup;
		camera: Camera;
		stageWidth: number;
		stageHeight: number;
		effectiveMode: WorkspaceMode;
		activeProviderLabel: string;
		globalModelSummary: string;
		modelOptions: readonly OcrModelOption[];
		isTransitioning: boolean;
		docked?: boolean;
		captureIndex?: number;
		onLatexChange: (latex: string) => void;
		onChangeModel: (override: OcrModelSelection | null) => void;
		onDblClick: (e: MouseEvent) => void;
		onRerun: () => void;
		onCopy: () => void;
		onToggleZoom: () => void;
		onDelete: () => void;
		onClose: () => void;
	}

	let {
		group,
		camera,
		stageWidth,
		stageHeight,
		effectiveMode,
		activeProviderLabel,
		globalModelSummary,
		modelOptions,
		isTransitioning,
		docked = false,
		captureIndex,
		onLatexChange,
		onChangeModel,
		onDblClick,
		onRerun,
		onCopy,
		onToggleZoom,
		onDelete,
		onClose
	}: Props = $props();

	const statusId = $props.id();
	let katexLoaded = $state(isKatexLoaded());

	$effect(() => {
		if (!group.latex.trim()) return;
		if (isKatexLoaded()) {
			katexLoaded = true;
			return;
		}
		let cancelled = false;
		void loadKatex()
			.then(() => {
				if (!cancelled) katexLoaded = true;
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});

	const layout = $derived(
		docked || group.zoomed
			? null
			: computePopoverLayout(group.rect, camera, stageWidth, stageHeight)
	);
	const katexHtml = $derived.by(() => {
		void katexLoaded;
		return renderKatexSync(group.latex);
	});
	const selectedModelValue = $derived(serializeModelSelection(group.modelOverride));
	const isOverridden = $derived(group.modelOverride !== null);
	const onnxOptions = $derived(modelOptions.filter((opt) => opt.group === 'onnx'));
	const providerOptions = $derived(modelOptions.filter((opt) => opt.group === 'providers'));
	const isDockedView = $derived(docked && !group.zoomed);
	const undockedLabel = $derived(
		captureIndex !== undefined ? `Captured LaTeX result ${captureIndex}` : 'Captured LaTeX result'
	);
	const progressMessage = $derived(group.ocrProgress?.message ?? `Running ${activeProviderLabel}…`);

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
	{#if group.zoomed}
		<div class="modal-actions" role="group" aria-label="Capture actions">
			<button
				type="button"
				class="tab-btn"
				onclick={onRerun}
				disabled={group.isRecognizing}
				aria-label="Re-run OCR"
				title="Re-run OCR"
			>
				<Icon name="refresh-cw" size={14} class={group.isRecognizing ? 'blob-spin' : ''} />
			</button>
			<button
				type="button"
				class={['tab-btn', 'copy-capture-btn', { copied: group.copied }]}
				onclick={onCopy}
				disabled={group.isRecognizing || !group.latex.trim()}
				aria-label={group.copied ? 'Copied for LLM' : 'Copy for LLM'}
				title={group.copied ? 'Copied!' : 'Copy for LLM'}
			>
				<Icon name={group.copied ? 'check' : 'copy'} size={14} />
			</button>
			<button
				type="button"
				class="tab-btn"
				onclick={onToggleZoom}
				aria-label="Exit zoomed view"
				title="Exit zoomed view"
			>
				<Icon name="minimize-2" size={14} />
			</button>
			<button
				type="button"
				class="tab-btn delete-capture-btn"
				onclick={onDelete}
				aria-label="Delete capture"
				title="Delete capture"
			>
				<Icon name="trash" size={14} />
			</button>
			<button type="button" class="tab-btn" onclick={onClose} aria-label="Close" title="Close">
				<Icon name="x" size={14} />
			</button>
		</div>
	{/if}
	{#if docked && !group.zoomed}
		<div class="docked-header">
			<span class="docked-title">Capture</span>
			<div class="docked-actions" role="group" aria-label="Capture actions">
				<button
					type="button"
					class="tab-btn"
					onclick={onRerun}
					disabled={group.isRecognizing}
					aria-label="Re-run OCR"
					title="Re-run OCR"
				>
					<Icon name="refresh-cw" size={14} class={group.isRecognizing ? 'blob-spin' : ''} />
				</button>
				<button
					type="button"
					class={['tab-btn', 'copy-capture-btn', { copied: group.copied }]}
					onclick={onCopy}
					disabled={group.isRecognizing || !group.latex.trim()}
					aria-label={group.copied ? 'Copied for LLM' : 'Copy for LLM'}
					title={group.copied ? 'Copied!' : 'Copy for LLM'}
				>
					<Icon name={group.copied ? 'check' : 'copy'} size={14} />
				</button>
				<button
					type="button"
					class="tab-btn"
					onclick={onToggleZoom}
					aria-label="Expand capture view"
					title="Expand capture view"
				>
					<Icon name="maximize-2" size={14} />
				</button>
				<button
					type="button"
					class="tab-btn delete-capture-btn"
					onclick={onDelete}
					aria-label="Delete capture"
					title="Delete capture"
				>
					<Icon name="trash" size={14} />
				</button>
				<button type="button" class="tab-btn" onclick={onClose} aria-label="Close" title="Close">
					<Icon name="x" size={14} />
				</button>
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
			<ScrollableMath class="katex-box" label="Rendered math formula">
				{#if katexHtml}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html katexHtml}
				{:else if group.latex.trim()}
					<code class="katex-fallback">{group.latex}</code>
				{:else}
					<span class="placeholder">Type LaTeX below to preview…</span>
				{/if}
			</ScrollableMath>

			<textarea
				class="latex-input"
				aria-label="LaTeX source"
				placeholder="Edit LaTeX…"
				value={group.latex}
				oninput={(e) => onLatexChange(e.currentTarget.value)}
				rows="2"
				spellcheck="false"></textarea>
		{/if}

		<div class="popover-model-bar">
			<div class="model-picker-row">
				<span
					class={['model-scope-badge', { overridden: isOverridden }]}
					title={isOverridden
						? 'Overridden for this capture only (does not change global default)'
						: 'Using global default OCR model'}
				>
					{isOverridden ? 'This capture' : 'Global'}
				</span>
				<select
					class={['model-select', { overridden: isOverridden }]}
					aria-label="OCR model for this capture"
					value={selectedModelValue}
					ondblclick={(e) => e.stopPropagation()}
					onchange={(e) => onChangeModel(parseModelSelection(e.currentTarget.value))}
				>
					<option value="">Default ({globalModelSummary})</option>
					<optgroup label="In-Browser ONNX">
						{#each onnxOptions as opt (opt.value)}
							<option value={opt.value}>{opt.label}</option>
						{/each}
					</optgroup>
					<optgroup label="Other Providers">
						{#each providerOptions as opt (opt.value)}
							<option value={opt.value}>{opt.label}</option>
						{/each}
					</optgroup>
				</select>
			</div>
			{#if group.ocrNote}
				<span class="popover-note" title={group.ocrNote}>
					{group.ocrNote}
				</span>
			{/if}
		</div>
	</div>
{/snippet}

{#if group.zoomed}
	<ModalDialog
		open={true}
		onClose={onToggleZoom}
		ariaLabel={undockedLabel}
		class="popover zoomed"
		viewTransitionName={isTransitioning ? 'capture-popover-zoom' : undefined}
		ondblclick={onDblClick}
	>
		{@render popoverContent()}
	</ModalDialog>
{:else}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<svelte:element
		this={isDockedView ? 'div' : 'aside'}
		class={[
			'popover',
			{
				docked: isDockedView,
				inline: !docked && Boolean(layout?.inline),
				'select-passthrough': !docked && effectiveMode === 'select'
			}
		]}
		style:view-transition-name={isTransitioning ? 'capture-popover-zoom' : undefined}
		style:left={layout ? `${layout.left}px` : undefined}
		style:top={layout ? `${layout.top}px` : undefined}
		style:width={layout && layout.width !== null ? `${layout.width}px` : undefined}
		style:height={layout && layout.height !== null ? `${layout.height}px` : undefined}
		aria-label={isDockedView ? undefined : undockedLabel}
		ondblclick={onDblClick}
	>
		{@render popoverContent()}
	</svelte:element>
{/if}

<style>
	.popover {
		position: absolute;
		z-index: 26;
		box-sizing: border-box;
		width: 380px;
		max-width: calc(100% - 32px);
		background: var(--md-sys-color-surface-container);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-medium);
		box-shadow: var(--md-sys-elevation-level2);
		padding: 0;
		display: flex;
		flex-direction: column;
		user-select: text;
	}

	.popover.inline {
		box-sizing: border-box;
		max-width: none;
	}

	.popover.select-passthrough {
		pointer-events: none;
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
		display: inline-flex;
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-small);
		box-shadow: var(--md-sys-elevation-level1);
		background: var(--md-sys-color-surface-container);
	}

	.tab-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 28px;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		cursor: pointer;
	}

	.modal-actions .tab-btn:first-child {
		border-start-start-radius: calc(var(--md-sys-shape-corner-small) - 1px);
		border-end-start-radius: calc(var(--md-sys-shape-corner-small) - 1px);
	}

	.modal-actions .tab-btn:last-child {
		border-start-end-radius: calc(var(--md-sys-shape-corner-small) - 1px);
		border-end-end-radius: calc(var(--md-sys-shape-corner-small) - 1px);
	}

	.tab-btn:focus-visible {
		position: relative;
		z-index: 1;
	}

	.tab-btn + .tab-btn {
		border-left: 1px solid var(--md-sys-color-outline-variant);
	}

	.tab-btn:hover:not(:disabled) {
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
	}

	.tab-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	.copy-capture-btn.copied {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
	}

	.delete-capture-btn:hover:not(:disabled) {
		color: var(--md-sys-color-error);
		background: var(--md-sys-color-error-container);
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

	.popover.inline .popover-body,
	:global(dialog.popover.zoomed) .popover-body {
		padding: 14px 14px 50px;
	}

	:global(::view-transition-group(capture-popover-zoom)) {
		z-index: 100;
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

	.katex-fallback {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-variant);
		background: transparent;
		padding: 0;
	}

	.placeholder {
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-subtle);
	}

	.latex-input {
		width: 100%;
		flex: 1;
		min-height: 56px;
		box-sizing: border-box;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		line-height: 1.5;
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
		resize: none;
		transition:
			border-color var(--motion) ease,
			background-color var(--motion) ease;
	}

	.latex-input:hover {
		border-color: var(--md-sys-color-outline-strong);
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
		flex-shrink: 0;
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: 1.2;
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

	.model-select {
		flex: 1;
		min-inline-size: 0;
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
		cursor: pointer;
		text-overflow: ellipsis;
		transition:
			border-color var(--motion) ease,
			background-color var(--motion) ease;
	}

	.model-select:hover {
		border-color: var(--md-sys-color-outline-strong);
		background: var(--md-sys-color-surface-container);
	}

	.model-select.overridden {
		border-color: color-mix(in oklch, var(--md-sys-color-primary) 45%, transparent);
		background: var(--md-sys-color-surface-container);
	}

	.model-select:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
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
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2-5);
		border-block-end: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container);
	}

	.docked-title {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--md-sys-color-on-surface-variant);
	}

	.docked-actions {
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}
</style>
