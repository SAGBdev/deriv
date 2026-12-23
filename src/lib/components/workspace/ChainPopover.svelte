<script module lang="ts">
	const MAX_SCROLL_OFFSETS = 32;
	const scrollOffsets: Record<string, number> = {};

	function saveScrollOffset(chainId: string, top: number) {
		delete scrollOffsets[chainId];
		scrollOffsets[chainId] = top;
		const keys = Object.keys(scrollOffsets);
		if (keys.length > MAX_SCROLL_OFFSETS) {
			delete scrollOffsets[keys[0]];
		}
	}
</script>

<script lang="ts">
	import { flushSync, untrack } from 'svelte';
	import {
		announceAssertive,
		announcePolite,
		clearAnnouncerThrottle
	} from '#lib/a11y/announcer.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import MathPreview from '#lib/components/ui/MathPreview.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
	import { composeChainLatex } from '#lib/workspace/chain-format.ts';
	import type { CaptureChain } from '#lib/workspace/graph.ts';
	import type { CaptureGroup, ChainFormat } from '#lib/workspace/types.ts';
	import type { ChainPopoverActions, PopoverPresentation } from './contracts.ts';

	interface Props {
		chain: CaptureChain;
		groups: CaptureGroup[];
		presentation: PopoverPresentation;
		format: ChainFormat;
		groupIndex?: number;
		copied?: boolean;
		actions: ChainPopoverActions;
	}

	let {
		chain,
		groups,
		presentation,
		format,
		groupIndex,
		copied = false,
		actions
	}: Props = $props();

	function attachChainScroll(el: HTMLElement) {
		const saved = scrollOffsets[chain.id];
		if (typeof saved === 'number') {
			el.scrollTop = saved;
		}
		const onScroll = () => {
			saveScrollOffset(chain.id, el.scrollTop);
		};
		el.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			saveScrollOffset(chain.id, el.scrollTop);
			el.removeEventListener('scroll', onScroll);
		};
	}

	const orderedGroups = $derived.by(() => {
		const byId = new Map(groups.map((g) => [g.id, g]));
		return chain.orderedIds.map((id) => byId.get(id)).filter((g): g is CaptureGroup => Boolean(g));
	});

	const uid = $props.id();
	const isRecognizingAny = $derived(orderedGroups.some((g) => g.isRecognizing));
	const failedSteps = $derived(
		orderedGroups
			.map((step, idx) => ({ idx: idx + 1, error: step.ocrError?.trim() ?? '' }))
			.filter((entry) => entry.error.length > 0)
	);
	const isModal = $derived(presentation === 'modal');
	const groupActionsLabel = $derived(
		groupIndex !== undefined ? `Group ${groupIndex} actions` : 'Group actions'
	);
	const previewLabel = $derived(
		groupIndex !== undefined
			? `Rendered joined output for group ${groupIndex}`
			: 'Rendered joined output'
	);
	const modalLabel = $derived(
		groupIndex !== undefined ? `Joined capture group ${groupIndex}` : 'Joined capture group'
	);

	let wasRecognizingAny = false;
	$effect(() => {
		const recognizing = isRecognizingAny;
		const throttleKey = `chain-progress:${chain.id}`;
		if (recognizing && !wasRecognizingAny) {
			announcePolite('Updating linked captures…', { throttleKey, minIntervalMs: 1500 });
		} else if (!recognizing && wasRecognizingAny) {
			clearAnnouncerThrottle(throttleKey);
			if (failedSteps.length > 0) {
				const first = failedSteps[0];
				const message =
					failedSteps.length === 1
						? `Step ${first.idx} OCR error: ${first.error}`
						: `${failedSteps.length} linked capture steps failed OCR. Step ${first.idx}: ${first.error}`;
				announceAssertive(message);
			} else {
				announcePolite('Linked captures updated.');
			}
		}
		wasRecognizingAny = recognizing;
		return () => {
			clearAnnouncerThrottle(throttleKey);
		};
	});

	const PREVIEW_DEBOUNCE_MS = 150;

	const chainNodes = $derived(
		orderedGroups.map((g) => ({
			latex: g.latex,
			comment: g.comment
		}))
	);

	const hasCopyableOutput = $derived(
		orderedGroups.some((g) => Boolean(g.latex.trim() || g.comment.trim()))
	);

	let previewLatex = $state('');

	let lastRenderContextKey: string | null = null;
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;

	function clearPreviewDebounce() {
		if (debounceTimer !== null) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
	}

	function flushPreviewRender() {
		if (debounceTimer === null || format === 'markdown') return;
		clearPreviewDebounce();
		flushSync(() => {
			previewLatex = hasCopyableOutput ? composeChainLatex(chainNodes, format) : '';
		});
	}

	$effect(() => {
		if (format === 'markdown') {
			previewLatex = '';
			lastRenderContextKey = null;
			return;
		}

		const currentFormat = format;
		const nodes = chainNodes;
		const contextKey = `${chain.id}:${currentFormat}`;
		const contextChanged = contextKey !== lastRenderContextKey;
		lastRenderContextKey = contextKey;

		if (!hasCopyableOutput) {
			previewLatex = '';
			return;
		}

		if (contextChanged || !untrack(() => previewLatex)) {
			previewLatex = composeChainLatex(nodes, currentFormat);
			return;
		}

		debounceTimer = setTimeout(() => {
			debounceTimer = null;
			previewLatex = composeChainLatex(nodes, currentFormat);
		}, PREVIEW_DEBOUNCE_MS);

		return clearPreviewDebounce;
	});

	const FORMAT_OPTIONS: { value: ChainFormat; label: string; title: string }[] = [
		{
			value: 'aligned',
			label: 'Align at =',
			title: 'Align equations at = or relation symbols (\\begin{aligned})'
		},
		{
			value: 'gather',
			label: 'Centered',
			title: 'Center each line independently (\\begin{gathered})'
		},
		{
			value: 'markdown',
			label: 'Markdown',
			title: 'Separate comments and $$…$$ math blocks'
		}
	];
</script>

{#snippet chainContent()}
	<header class="ui-panel-header chain-header">
		<div class="chain-title-row">
			<span class="chain-badge">
				<Icon name="link-2" size={14} />
				{#if groupIndex !== undefined}
					<span>Group {groupIndex}</span>
					<span aria-hidden="true">·</span>
				{/if}
				<span>{orderedGroups.length} linked</span>
			</span>
			<div class="format-tabs" role="group" aria-label="Output format">
				{#each FORMAT_OPTIONS as opt (opt.value)}
					<button
						type="button"
						class={['format-btn', { active: format === opt.value }]}
						aria-pressed={format === opt.value}
						title={opt.title}
						onclick={() => actions.onSetFormat(opt.value)}
					>
						{opt.label}
					</button>
				{/each}
			</div>
		</div>

		<div class="chain-actions" role="group" aria-label={groupActionsLabel}>
			<button
				type="button"
				class={['ui-btn-icon', 'ui-btn-icon-sm', 'icon-btn', 'copy-btn', { copied }]}
				onclick={actions.onCopy}
				disabled={!hasCopyableOutput}
				aria-label={copied ? 'Copied group output' : 'Copy joined output'}
				title={copied ? 'Copied!' : 'Copy joined output'}
			>
				<Icon name={copied ? 'check' : 'copy'} size={14} />
			</button>
			<button
				type="button"
				class="ui-btn-icon ui-btn-icon-sm icon-btn"
				onclick={actions.onToggleZoom}
				aria-label={isModal ? 'Exit expanded view' : 'Expand group view'}
				title={isModal ? 'Exit expanded view' : 'Expand group view'}
			>
				<Icon name={isModal ? 'minimize-2' : 'maximize-2'} size={14} />
			</button>
			<button
				type="button"
				class="ui-btn-icon ui-btn-icon-sm icon-btn"
				onclick={actions.onClose}
				aria-label="Close group"
				title="Close"
			>
				<Icon name="x" size={14} />
			</button>
		</div>
	</header>

	<div class="chain-body" {@attach attachChainScroll}>
		<ScrollableMath class="chain-preview" label={previewLabel}>
			{#if isRecognizingAny}
				<p class="preview-status">Updating linked captures…</p>
			{/if}

			{#if format === 'markdown'}
				{#if hasCopyableOutput}
					<div class="markdown-preview">
						{#each orderedGroups as step, idx (step.id)}
							{#if step.comment.trim() || step.latex.trim()}
								<div class="md-step">
									{#if step.comment.trim()}
										<p class="md-comment">{step.comment}</p>
									{/if}
									{#if step.latex.trim()}
										<MathPreview
											latex={step.latex}
											label={`Step ${idx + 1} formula`}
											class="md-math"
										/>
									{/if}
								</div>
							{/if}
						{/each}
					</div>
				{:else}
					<p class="empty-preview">No LaTeX recognized yet.</p>
				{/if}
			{:else if previewLatex}
				<div class="katex-output">
					<MathPreview latex={previewLatex} scrollable={false} />
				</div>
			{:else}
				<p class="empty-preview">No LaTeX recognized yet.</p>
			{/if}
		</ScrollableMath>

		<section class="chain-steps" aria-label="Linked capture steps">
			{#each orderedGroups as step, idx (step.id)}
				{@const latexId = `${uid}-latex-${step.id}`}
				{@const commentId = `${uid}-comment-${step.id}`}
				<div class="step-row">
					<span class="step-num" aria-hidden="true">{idx + 1}</span>
					<div class="step-fields">
						<div class="step-field">
							<label class="step-field-label" for={latexId}>Step {idx + 1} LaTeX</label>
							<input
								id={latexId}
								type="text"
								class="ui-input step-latex"
								value={step.latex}
								oninput={(e) => actions.onLatexChange(step.id, e.currentTarget.value)}
								onblur={flushPreviewRender}
								placeholder="LaTeX expression…"
								spellcheck="false"
							/>
						</div>
						<div class="step-field">
							<label class="step-field-label" for={commentId}>Step {idx + 1} comment</label>
							<input
								id={commentId}
								type="text"
								class="ui-input step-comment"
								value={step.comment}
								oninput={(e) => actions.onCommentChange(step.id, e.currentTarget.value)}
								onblur={flushPreviewRender}
								placeholder="Add comment (optional)…"
							/>
						</div>
						{#if step.ocrError}
							<p class="step-error" role="alert" aria-live="off">{step.ocrError}</p>
						{/if}
					</div>
					<div class="step-controls">
						<button
							type="button"
							class="ui-btn-icon step-btn"
							onclick={() => actions.onRerunCapture(step)}
							disabled={step.isRecognizing}
							aria-label={`Re-run OCR for step ${idx + 1}`}
							title="Re-run OCR"
						>
							<Icon name="refresh-cw" size={13} class={step.isRecognizing ? 'ui-spin' : ''} />
						</button>
						<button
							type="button"
							class="ui-btn-icon ui-btn-danger step-btn unlink-btn"
							onclick={() => actions.onUnlinkCapture(step.id)}
							aria-label={`Unlink step ${idx + 1}`}
							title="Unlink from group"
						>
							<Icon name="unlink" size={13} />
						</button>
					</div>
				</div>
			{/each}
		</section>
	</div>
{/snippet}

{#if isModal}
	<ModalDialog
		open={true}
		onClose={actions.onToggleZoom}
		ariaLabel={modalLabel}
		class="chain-popover zoomed"
		onpointerdown={(e: PointerEvent) => e.stopPropagation()}
	>
		{@render chainContent()}
	</ModalDialog>
{:else}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="chain-popover docked" onpointerdown={(e: PointerEvent) => e.stopPropagation()}>
		{@render chainContent()}
	</div>
{/if}

<style>
	.chain-popover {
		display: flex;
		flex-direction: column;
		border: 1.5px solid color-mix(in oklch, var(--md-sys-color-tertiary) 48%, transparent);
		overflow: hidden;
		color: var(--md-sys-color-on-surface);
	}

	:global(dialog.chain-popover.zoomed) {
		width: min(760px, calc(100vw - 32px));
		max-height: min(84dvh, 720px);
		display: flex;
		flex-direction: column;
		border-radius: var(--md-sys-shape-corner-large);
		border: 1.5px solid color-mix(in oklch, var(--md-sys-color-tertiary) 48%, transparent);
		background: var(--md-sys-color-surface-container);
		box-shadow: var(--md-sys-elevation-level2);
		overflow: hidden;
		color: var(--md-sys-color-on-surface);
	}

	.chain-header {
		padding-block: var(--md-sys-space-2-5);
		padding-inline: var(--md-sys-space-4);
		background: var(--md-sys-color-tertiary-container);
		border-block-end: 1px solid color-mix(in oklch, var(--md-sys-color-tertiary) 24%, transparent);
		flex-wrap: wrap;
	}

	.chain-title-row {
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-2);
		flex-wrap: wrap;
	}

	.chain-badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--md-sys-color-tertiary);
		letter-spacing: 0.01em;
	}

	.format-tabs {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border-radius: var(--md-sys-shape-corner-small);
		background: color-mix(in oklch, var(--md-sys-color-tertiary) 10%, transparent);
	}

	.format-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 0;
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: 3px;
		padding-inline: 8px;
		border-radius: var(--md-sys-shape-corner-extra-small);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.format-btn:hover:not(.active) {
		color: var(--md-sys-color-tertiary);
	}

	.format-btn.active {
		background: var(--md-sys-color-tertiary);
		color: var(--md-sys-color-on-primary);
	}

	.chain-actions {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.icon-btn {
		border: 0;
	}

	.icon-btn:hover:not(:disabled) {
		background: color-mix(in oklch, var(--md-sys-color-tertiary) 14%, transparent);
		color: var(--md-sys-color-tertiary);
	}

	.icon-btn.copy-btn.copied {
		color: var(--md-sys-color-success);
	}

	.chain-body {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}

	.chain-body :global(.chain-preview) {
		padding: var(--md-sys-space-3);
		border-block-end: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface);
	}

	.preview-status {
		margin: 0 0 var(--md-sys-space-2);
		font-size: var(--text-xs);
		color: var(--md-sys-color-tertiary);
	}

	.katex-output {
		font-size: var(--text-base);
		text-align: center;
	}

	.markdown-preview {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-2);
	}

	.md-step {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.md-comment {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-variant);
		line-height: 1.45;
		text-wrap: pretty;
	}

	.md-step :global(.md-math) {
		overflow-x: auto;
	}

	.empty-preview {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-subtle);
		text-align: center;
	}

	.chain-steps {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-4);
	}

	.step-row {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: start;
		gap: var(--md-sys-space-2);
	}

	.step-num {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		margin-block-start: 4px;
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-tertiary-container);
		color: var(--md-sys-color-tertiary);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.step-fields {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1-5);
		min-width: 0;
	}

	.step-field {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-0-5);
		min-width: 0;
	}

	.step-field-label {
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		color: var(--md-sys-color-on-surface-variant);
	}

	.step-latex,
	.step-comment {
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2-5);
		font-size: var(--text-xs);
	}

	.step-latex {
		font-family: var(--font-mono);
	}

	.step-comment {
		font-family: var(--font-sans);
		color: var(--md-sys-color-on-surface-variant);
	}

	.step-error {
		margin: 0;
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-error-container);
		color: var(--md-sys-color-error);
		font-size: var(--text-xs);
		line-height: var(--leading-normal);
		text-wrap: pretty;
	}

	.step-controls {
		display: flex;
		align-items: center;
		gap: 2px;
		margin-block-start: 2px;
	}

	.step-btn {
		inline-size: 26px;
		block-size: 26px;
		border: 0;
	}

	.step-btn:hover:not(:disabled, .unlink-btn) {
		background: var(--md-sys-color-primary-container);
	}

	.chain-popover.docked {
		position: static;
		z-index: auto;
		width: 100%;
		max-height: none;
		box-shadow: none;
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface);
	}
</style>
