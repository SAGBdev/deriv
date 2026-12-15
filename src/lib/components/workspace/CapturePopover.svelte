<script lang="ts">
	import 'katex/dist/katex.min.css';
	import type { Camera, CanvasMode } from '#lib/canvas/types.ts';
	import { computePopoverLayout, renderKatex } from '#lib/workspace/popover-layout.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		group: CaptureGroup;
		camera: Camera;
		stageWidth: number;
		stageHeight: number;
		effectiveMode: CanvasMode;
		activeProviderLabel: string;
		isTransitioning: boolean;
		onLatexChange: (latex: string) => void;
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
		isTransitioning,
		onLatexChange,
		onDblClick,
		onRerun,
		onCopy,
		onToggleZoom,
		onDelete,
		onClose
	}: Props = $props();

	const layout = $derived(computePopoverLayout(group.rect, camera, stageWidth, stageHeight));
	const katexHtml = $derived(renderKatex(group.latex));
</script>

{#if group.zoomed}
	<div class="modal-backdrop" role="presentation" onclick={onToggleZoom}></div>
{/if}

<aside
	class={[
		'popover',
		{
			inline: !group.zoomed && layout.inline,
			zoomed: group.zoomed,
			'select-passthrough': !group.zoomed && effectiveMode === 'select'
		}
	]}
	style:view-transition-name={isTransitioning ? 'capture-popover-zoom' : undefined}
	style:left={group.zoomed ? undefined : `${layout.left}px`}
	style:top={group.zoomed ? undefined : `${layout.top}px`}
	style:width={group.zoomed || layout.width === null ? undefined : `${layout.width}px`}
	style:height={group.zoomed || layout.height === null ? undefined : `${layout.height}px`}
	aria-label="Captured LaTeX result"
	ondblclick={onDblClick}
>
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
	<div class="popover-body">
		{#if group.isRecognizing}
			<div class="progress-wrap">
				<p class="status">
					{group.ocrProgress?.message ?? `Running ${activeProviderLabel}…`}
				</p>
				{#if typeof group.ocrProgress?.progress === 'number'}
					<progress value={group.ocrProgress.progress} max="100"></progress>
				{/if}
			</div>
		{:else if group.ocrError}
			<p class="error">{group.ocrError}</p>
		{:else}
			<div class="katex-box">
				{#if katexHtml}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html katexHtml}
				{:else}
					<span class="placeholder">Type LaTeX below to preview…</span>
				{/if}
			</div>

			<textarea
				class="latex-input"
				aria-label="LaTeX source"
				placeholder="Edit LaTeX…"
				value={group.latex}
				oninput={(e) => onLatexChange(e.currentTarget.value)}
				rows="2"
				spellcheck="false"></textarea>
		{/if}

		<span class="popover-model" title={group.ocrNote ?? group.modelLabel}>
			{group.ocrNote ?? group.modelLabel}
		</span>
	</div>
</aside>

<style>
	.popover {
		position: absolute;
		z-index: 26;
		box-sizing: border-box;
		width: 380px;
		max-width: calc(100% - 32px);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-popover);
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

	.modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 38;
		background: light-dark(
			color-mix(in oklab, var(--stone-900) 24%, transparent),
			color-mix(in oklab, var(--obsidian-975) 60%, transparent)
		);
	}

	.popover.zoomed {
		position: fixed;
		z-index: 39;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%) scale(1.35);
		max-width: calc(74vw - 32px);
		max-height: calc(74dvh - 32px);
	}

	.modal-actions {
		position: absolute;
		bottom: 10px;
		left: 50%;
		transform: translateX(-50%);
		display: inline-flex;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-sm);
		overflow: hidden;
		background: var(--color-bg-subtle);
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
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.tab-btn + .tab-btn {
		border-left: 1px solid var(--color-border-subtle);
	}

	.tab-btn:hover:not(:disabled) {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.tab-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	.copy-capture-btn.copied {
		color: var(--color-success);
		background: var(--color-success-subtle);
	}

	.delete-capture-btn:hover:not(:disabled) {
		color: var(--color-danger);
		background: var(--color-danger-subtle);
	}

	.popover-body {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
		overflow-y: auto;
		flex: 1;
		min-height: 0;
	}

	.popover.inline .popover-body,
	.popover.zoomed .popover-body {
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
		accent-color: var(--color-accent);
	}

	.status {
		margin: 0;
		font-size: var(--text-base);
		color: var(--color-fg-muted);
	}

	.error {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-danger);
		background: var(--color-danger-subtle);
		padding: 8px 10px;
		border-radius: var(--radius-sm);
	}

	.katex-box {
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-md);
		padding: 12px;
		min-height: 56px;
		overflow-x: auto;
		background: var(--color-bg);
	}

	.katex-box :global(.katex-display) {
		margin: 0;
	}

	.placeholder {
		font-size: var(--text-sm);
		color: var(--color-fg-subtle);
	}

	.latex-input {
		width: 100%;
		flex: 1;
		min-height: 56px;
		box-sizing: border-box;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		line-height: 1.5;
		padding: 8px 10px;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		background: var(--color-bg-muted);
		color: var(--color-fg);
		resize: none;
		transition:
			border-color var(--motion) ease,
			background-color var(--motion) ease;
	}

	.latex-input:hover {
		border-color: var(--color-border);
	}

	.latex-input:focus {
		outline: none;
		border-color: var(--color-focus);
		background: var(--color-bg-subtle);
	}

	.popover-model {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
		border-top: 1px solid var(--color-border-subtle);
		padding-top: 8px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
