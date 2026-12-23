<script module lang="ts">
	const scrollOffsets: Record<string, number> = {};
</script>

<script lang="ts">
	import { announcePolite, clearAnnouncerThrottle } from '#lib/a11y/announcer.svelte.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
	import { composeChainLatex, type CaptureChain } from '#lib/workspace/graph.ts';
	import { isKatexLoaded, loadKatex, renderKatexSync } from '#lib/workspace/popover-layout.ts';
	import type { CaptureGroup, ChainFormat } from '#lib/workspace/types.ts';

	interface Props {
		chain: CaptureChain;
		groups: CaptureGroup[];
		camera: Camera;
		stageWidth: number;
		stageHeight: number;
		format: ChainFormat;
		zoomed: boolean;
		docked?: boolean;
		groupIndex?: number;
		copied: boolean;
		onSetFormat: (format: ChainFormat) => void;
		onLatexChange: (id: string, latex: string) => void;
		onCommentChange: (id: string, comment: string) => void;
		onRerunCapture: (group: CaptureGroup) => void;
		onUnlinkCapture: (id: string) => void;
		onCopy: () => void;
		onToggleZoom: () => void;
		onClose: () => void;
	}

	let {
		chain,
		groups,
		camera,
		stageWidth,
		stageHeight,
		format,
		zoomed,
		docked = false,
		groupIndex,
		copied,
		onSetFormat,
		onLatexChange,
		onCommentChange,
		onRerunCapture,
		onUnlinkCapture,
		onCopy,
		onToggleZoom,
		onClose
	}: Props = $props();

	function attachChainScroll(el: HTMLElement) {
		const saved = scrollOffsets[chain.id];
		if (typeof saved === 'number') {
			el.scrollTop = saved;
		}
		const onScroll = () => {
			scrollOffsets[chain.id] = el.scrollTop;
		};
		el.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			scrollOffsets[chain.id] = el.scrollTop;
			el.removeEventListener('scroll', onScroll);
		};
	}

	const orderedGroups = $derived.by(() => {
		const byId = new Map(groups.map((g) => [g.id, g]));
		return chain.orderedIds.map((id) => byId.get(id)).filter((g): g is CaptureGroup => Boolean(g));
	});

	const isRecognizingAny = $derived(orderedGroups.some((g) => g.isRecognizing));
	const isDockedView = $derived(docked && !zoomed);
	const undockedLabel = $derived(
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
			announcePolite('Linked captures updated.');
		}
		wasRecognizingAny = recognizing;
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

	let katexLoaded = $state(isKatexLoaded());

	const hasAnyLatex = $derived(
		format === 'markdown' ? orderedGroups.some((g) => Boolean(g.latex.trim())) : hasCopyableOutput
	);

	$effect(() => {
		if (!hasAnyLatex) return;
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

	let previewLatex = $state('');
	let katexHtml = $state<string | null>('');

	let lastRenderedLatex: string | null = null;
	let lastRenderContextKey: string | null = null;
	let renderedWithKatex = false;
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;

	function clearPreviewDebounce() {
		if (debounceTimer !== null) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
	}

	function renderCombinedPreview(
		nodes: readonly { latex: string; comment: string }[],
		currentFormat: 'aligned' | 'gather'
	) {
		const nextLatex = composeChainLatex(nodes, currentFormat);
		previewLatex = nextLatex;
		if (!nextLatex) {
			katexHtml = '';
			lastRenderedLatex = '';
			return;
		}
		if (nextLatex === lastRenderedLatex && renderedWithKatex) {
			return;
		}
		const html = renderKatexSync(nextLatex);
		if (html !== null) {
			katexHtml = html;
			lastRenderedLatex = nextLatex;
			renderedWithKatex = true;
		} else {
			katexHtml = null;
			lastRenderedLatex = null;
			renderedWithKatex = false;
		}
	}

	function flushPreviewRender() {
		if (debounceTimer === null || format === 'markdown') return;
		clearPreviewDebounce();
		if (!hasCopyableOutput) {
			previewLatex = '';
			katexHtml = '';
			lastRenderedLatex = '';
			return;
		}
		renderCombinedPreview(chainNodes, format);
	}

	$effect(() => {
		clearPreviewDebounce();

		if (format === 'markdown') {
			previewLatex = '';
			katexHtml = '';
			lastRenderedLatex = null;
			lastRenderContextKey = null;
			renderedWithKatex = false;
			return;
		}

		const currentFormat = format;
		const nodes = chainNodes;
		const loaded = katexLoaded;
		const contextKey = `${chain.id}:${currentFormat}`;
		const contextChanged = contextKey !== lastRenderContextKey;
		lastRenderContextKey = contextKey;

		if (!hasCopyableOutput) {
			previewLatex = '';
			katexHtml = '';
			lastRenderedLatex = '';
			return;
		}

		if (!loaded) {
			previewLatex = composeChainLatex(nodes, currentFormat);
			katexHtml = null;
			lastRenderedLatex = null;
			renderedWithKatex = false;
			return;
		}

		if (contextChanged || !renderedWithKatex) {
			renderCombinedPreview(nodes, currentFormat);
			return;
		}

		debounceTimer = setTimeout(() => {
			debounceTimer = null;
			renderCombinedPreview(nodes, currentFormat);
		}, PREVIEW_DEBOUNCE_MS);

		return () => {
			clearPreviewDebounce();
		};
	});

	let prevStepKatex: Record<string, { latex: string; html: string } | undefined> = {};
	const stepKatexById = $derived.by<Record<string, string | null>>(() => {
		void katexLoaded;
		if (format !== 'markdown') return {};
		const nextCache: Record<string, { latex: string; html: string } | undefined> = {};
		const result: Record<string, string | null> = {};
		for (const step of orderedGroups) {
			if (!step.latex.trim()) {
				result[step.id] = '';
				continue;
			}
			const cached = prevStepKatex[step.id];
			if (cached && cached.latex === step.latex) {
				nextCache[step.id] = cached;
				result[step.id] = cached.html;
			} else {
				const html = renderKatexSync(step.latex);
				if (html !== null) {
					nextCache[step.id] = { latex: step.latex, html };
				}
				result[step.id] = html;
			}
		}
		prevStepKatex = nextCache;
		return result;
	});

	const anchorPos = $derived.by(() => {
		const terminal = orderedGroups[orderedGroups.length - 1];
		const targetRect = terminal ? terminal.rect : chain.bounds;
		const screenRight = worldToScreen(targetRect.x + targetRect.width, targetRect.y, camera);
		const panelW = Math.min(460, Math.max(300, stageWidth - 32));
		const panelH = Math.min(440, Math.max(260, stageHeight - 32));
		const margin = 16;

		let left = screenRight.x + 16;
		if (left + panelW > stageWidth - margin) {
			const screenLeft = worldToScreen(targetRect.x, targetRect.y, camera);
			left = screenLeft.x - panelW - 16;
		}
		left = Math.max(margin, Math.min(left, stageWidth - panelW - margin));

		let top = screenRight.y;
		top = Math.max(margin, Math.min(top, stageHeight - panelH - margin));

		return { left, top };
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
	<header class="chain-header">
		<div class="chain-title-row">
			<span class="chain-badge">
				<Icon name="link-2" size={14} />
				<span>{orderedGroups.length} linked</span>
			</span>
			<div class="format-tabs" role="group" aria-label="Output format">
				{#each FORMAT_OPTIONS as opt (opt.value)}
					<button
						type="button"
						class={['format-btn', { active: format === opt.value }]}
						aria-pressed={format === opt.value}
						title={opt.title}
						onclick={() => onSetFormat(opt.value)}
					>
						{opt.label}
					</button>
				{/each}
			</div>
		</div>

		<div class="chain-actions" role="group" aria-label="Group actions">
			<button
				type="button"
				class={['icon-btn', 'copy-btn', { copied }]}
				onclick={onCopy}
				disabled={!hasCopyableOutput}
				aria-label={copied ? 'Copied group output' : 'Copy joined output'}
				title={copied ? 'Copied!' : 'Copy joined output'}
			>
				<Icon name={copied ? 'check' : 'copy'} size={14} />
			</button>
			<button
				type="button"
				class="icon-btn"
				onclick={onToggleZoom}
				aria-label={zoomed ? 'Exit expanded view' : 'Expand group view'}
				title={zoomed ? 'Exit expanded view' : 'Expand group view'}
			>
				<Icon name={zoomed ? 'minimize-2' : 'maximize-2'} size={14} />
			</button>
			<button
				type="button"
				class="icon-btn"
				onclick={onClose}
				aria-label="Close group"
				title="Close"
			>
				<Icon name="x" size={14} />
			</button>
		</div>
	</header>

	<div class="chain-body" {@attach attachChainScroll}>
		<ScrollableMath class="chain-preview" label="Rendered joined output">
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
										{@const stepHtml = stepKatexById[step.id] ?? null}
										<ScrollableMath class="md-math" label={`Step ${idx + 1} formula`}>
											{#if stepHtml}
												<!-- eslint-disable-next-line svelte/no-at-html-tags -->
												{@html stepHtml}
											{:else}
												<code class="katex-fallback">{step.latex}</code>
											{/if}
										</ScrollableMath>
									{:else if !step.comment.trim()}
										<span class="empty-step">Step {idx + 1} empty</span>
									{/if}
								</div>
							{/if}
						{/each}
					</div>
				{:else}
					<p class="empty-preview">No LaTeX recognized yet.</p>
				{/if}
			{:else if katexHtml}
				<div class="katex-output">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html katexHtml}
				</div>
			{:else if previewLatex}
				<div class="katex-output">
					<code class="katex-fallback">{previewLatex}</code>
				</div>
			{:else}
				<p class="empty-preview">No LaTeX recognized yet.</p>
			{/if}
		</ScrollableMath>

		<section class="chain-steps" aria-label="Linked capture steps">
			{#each orderedGroups as step, idx (step.id)}
				<div class="step-row">
					<span class="step-num" aria-hidden="true">{idx + 1}</span>
					<div class="step-fields">
						<input
							type="text"
							class="step-latex"
							value={step.latex}
							oninput={(e) => onLatexChange(step.id, e.currentTarget.value)}
							onblur={flushPreviewRender}
							placeholder="LaTeX expression…"
							aria-label={`Step ${idx + 1} LaTeX`}
							spellcheck="false"
						/>
						<input
							type="text"
							class="step-comment"
							value={step.comment}
							oninput={(e) => onCommentChange(step.id, e.currentTarget.value)}
							onblur={flushPreviewRender}
							placeholder="Add comment (optional)…"
							aria-label={`Step ${idx + 1} comment`}
						/>
					</div>
					<div class="step-controls">
						<button
							type="button"
							class="step-btn"
							onclick={() => onRerunCapture(step)}
							disabled={step.isRecognizing}
							aria-label={`Re-run OCR for step ${idx + 1}`}
							title="Re-run OCR"
						>
							<Icon name="refresh-cw" size={13} class={step.isRecognizing ? 'spin' : ''} />
						</button>
						<button
							type="button"
							class="step-btn unlink-btn"
							onclick={() => onUnlinkCapture(step.id)}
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

{#if zoomed}
	<ModalDialog
		open={true}
		onClose={onToggleZoom}
		ariaLabel={undockedLabel}
		class="chain-popover zoomed"
		onpointerdown={(e: PointerEvent) => e.stopPropagation()}
	>
		{@render chainContent()}
	</ModalDialog>
{:else}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<svelte:element
		this={isDockedView ? 'div' : 'aside'}
		class={['chain-popover', { docked: isDockedView }]}
		style:left={docked ? undefined : `${anchorPos.left}px`}
		style:top={docked ? undefined : `${anchorPos.top}px`}
		aria-label={isDockedView ? undefined : undockedLabel}
		onpointerdown={(e: PointerEvent) => e.stopPropagation()}
	>
		{@render chainContent()}
	</svelte:element>
{/if}

<style>
	.chain-popover {
		position: absolute;
		z-index: 32;
		width: min(460px, calc(100vw - 32px));
		max-height: min(520px, calc(100dvh - 40px));
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-sheet-sm);
		border: 1.5px solid color-mix(in oklch, var(--color-chain) 48%, transparent);
		background: var(--color-bg-subtle);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
		color: var(--color-fg);
	}

	:global(dialog.chain-popover.zoomed) {
		width: min(760px, calc(100vw - 32px));
		max-height: min(84dvh, 720px);
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-sheet);
		border: 1.5px solid color-mix(in oklch, var(--color-chain) 48%, transparent);
		background: var(--color-bg-subtle);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
		color: var(--color-fg);
	}

	.chain-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: var(--md-sys-space-2-5, 0.625rem);
		padding-inline: var(--md-sys-space-4);
		background: var(--md-sys-color-tertiary-container);
		border-block-end: 1px solid color-mix(in oklch, var(--color-chain) 24%, transparent);
		flex-wrap: wrap;
	}

	.chain-title-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	.chain-badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-chain);
		letter-spacing: 0.01em;
	}

	.format-tabs {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding: 2px;
		border-radius: var(--radius-sm);
		background: color-mix(in oklch, var(--color-chain) 10%, transparent);
	}

	.format-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 0;
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: 3px;
		padding-inline: 8px;
		border-radius: calc(var(--radius-sm) - 2px);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.format-btn:hover:not(.active) {
		color: var(--color-chain);
	}

	.format-btn.active {
		background: var(--color-chain);
		color: var(--color-accent-fg);
	}

	.format-btn:focus-visible,
	.icon-btn:focus-visible,
	.step-btn:focus-visible,
	.step-latex:focus-visible,
	.step-comment:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 1px;
	}

	.chain-actions {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.icon-btn:hover:not(:disabled) {
		background: color-mix(in oklch, var(--color-chain) 14%, transparent);
		color: var(--color-chain);
	}

	.icon-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	.icon-btn.copy-btn.copied {
		color: var(--color-success);
	}

	.chain-body {
		display: flex;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}

	.chain-body :global(.chain-preview) {
		padding: var(--space-3);
		border-block-end: 1px solid var(--color-border-subtle);
		background: var(--color-bg);
	}

	.preview-status {
		margin: 0 0 var(--space-2);
		font-size: var(--text-xs);
		color: var(--color-chain);
	}

	.katex-output {
		font-size: var(--text-base);
		text-align: center;
	}

	.katex-fallback {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
		background: transparent;
		padding: 0;
	}

	.markdown-preview {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.md-step {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.md-comment {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		line-height: 1.45;
		text-wrap: pretty;
	}

	.md-step :global(.md-math) {
		overflow-x: auto;
	}

	.empty-preview,
	.empty-step {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-fg-subtle);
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
		gap: var(--space-2);
	}

	.step-num {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		margin-block-start: 4px;
		border-radius: var(--radius-xs);
		background: var(--color-chain-subtle);
		color: var(--color-chain);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.step-fields {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}

	.step-latex,
	.step-comment {
		width: 100%;
		border: 1px solid var(--color-border-control);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--color-bg);
		color: var(--color-fg);
		padding-block: var(--space-1-5);
		padding-inline: var(--md-sys-space-2-5, 0.625rem);
		transition: border-color var(--motion) ease;
	}

	.step-latex:hover,
	.step-comment:hover {
		border-color: var(--color-border-control-strong);
	}

	.step-latex {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
	}

	.step-comment {
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.step-controls {
		display: flex;
		align-items: center;
		gap: 2px;
		margin-block-start: 2px;
	}

	.step-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 26px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.step-btn:hover:not(:disabled) {
		background: var(--color-accent-subtle);
		color: var(--color-fg);
	}

	.step-btn.unlink-btn:hover:not(:disabled) {
		background: var(--color-danger-subtle);
		color: var(--color-danger);
	}

	.step-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	@keyframes chain-spin {
		to {
			transform: rotate(360deg);
		}
	}

	.step-btn :global(.spin) {
		animation: chain-spin 0.9s linear infinite;
	}

	@media (prefers-reduced-motion: reduce) {
		.step-btn :global(.spin) {
			animation: none;
		}
	}

	.chain-popover.docked {
		position: static;
		z-index: auto;
		width: 100%;
		max-height: none;
		box-shadow: none;
		border-radius: var(--radius-md);
		background: var(--color-bg);
	}
</style>
