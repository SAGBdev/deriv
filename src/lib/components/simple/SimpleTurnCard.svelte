<script lang="ts">
	import {
		announceAssertive,
		announcePolite,
		clearAnnouncerThrottle
	} from '#lib/a11y/announcer.svelte.ts';
	import { isFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import OcrModelSelect from '#lib/components/ocr/OcrModelSelect.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import MathPreview from '#lib/components/ui/MathPreview.svelte';
	import { parseModelSelection, serializeModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import type { SimpleCopyMode, SimpleTurn } from '#lib/simple/types.ts';

	interface Props {
		turn: SimpleTurn;
		index: number;
		activeModelValue: string;
		modelOptions: readonly OcrModelOption[];
		onInspectImage: (turn: SimpleTurn) => void;
		onCancel: (turnId: string) => void;
		onUpdateLatex: (turnId: string, latex: string) => void;
		onCopy: (turnId: string, mode: SimpleCopyMode) => void;
		onRerun: (turnId: string, modelOverride?: OcrModelSelection | null) => void;
		onDelete: (turnId: string) => void;
		onOpenSettings: () => void;
	}

	let {
		turn,
		index,
		activeModelValue,
		modelOptions,
		onInspectImage,
		onCancel,
		onUpdateLatex,
		onCopy,
		onRerun,
		onDelete,
		onOpenSettings
	}: Props = $props();

	let editing = $state(false);
	let cardEl = $state<HTMLElement | null>(null);

	const editorId = $props.id();

	const committedModelValue = $derived(
		turn.modelOverride ? serializeModelSelection(turn.modelOverride) : activeModelValue
	);
	let pendingModelValue = $state<string | null>(null);
	const selectedModelValue = $derived(pendingModelValue ?? committedModelValue);

	$effect(() => {
		void turn.id;
		void committedModelValue;
		pendingModelValue = null;
	});

	const progressPercent = $derived.by(() => {
		const raw = turn.progress?.progress;
		if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
		const normalized = raw > 1 ? raw : raw * 100;
		return Math.min(100, Math.max(0, Math.round(normalized)));
	});

	const formattedDuration = $derived.by(() => {
		if (turn.durationMs === null) return null;
		if (turn.durationMs < 1000) return `${turn.durationMs} ms`;
		return `${(turn.durationMs / 1000).toFixed(1)} s`;
	});

	let wasRunning = false;
	let lastAnnouncedError: string | null = null;

	function focusCardPrimaryControl() {
		void restoreFocusAfterTick([
			() => cardEl?.querySelector<HTMLElement>('.running-actions .action-btn'),
			() => cardEl?.querySelector<HTMLElement>('.action-btn.primary'),
			() => cardEl?.querySelector<HTMLElement>('.action-btn'),
			() => cardEl?.querySelector<HTMLElement>('.thumb-btn'),
			'#simple-main'
		]);
	}

	$effect(() => {
		const running = turn.status === 'running';
		const throttleKey = `simple-ocr:${turn.id}`;
		if (running && turn.progress?.message) {
			announcePolite(turn.progress.message, { throttleKey, minIntervalMs: 1500 });
		} else if (wasRunning && turn.status === 'done') {
			clearAnnouncerThrottle(throttleKey);
			announcePolite('Recognition complete.');
		}
		if (wasRunning && !running) {
			void restoreFocusAfterTick([
				() =>
					document.activeElement instanceof HTMLElement &&
					document.activeElement !== document.body &&
					isFocusableElement(document.activeElement)
						? document.activeElement
						: null,
				() => cardEl?.querySelector<HTMLElement>('.action-btn.primary'),
				() => cardEl?.querySelector<HTMLElement>('.action-btn'),
				() => cardEl?.querySelector<HTMLElement>('.thumb-btn'),
				'#simple-main'
			]);
		}
		wasRunning = running;
	});

	$effect(() => {
		if (turn.status === 'error' && turn.error && turn.error !== lastAnnouncedError) {
			announceAssertive(`OCR error: ${turn.error}`);
		}
		lastAnnouncedError = turn.error;
	});

	function handleModelChange(nextValue: string) {
		pendingModelValue = nextValue === committedModelValue ? null : nextValue;
	}

	function handleCancel() {
		onCancel(turn.id);
		focusCardPrimaryControl();
	}

	function handleRetry() {
		onRerun(turn.id);
		focusCardPrimaryControl();
	}

	function handleDelete() {
		onDelete(turn.id);
		void restoreFocusAfterTick([
			() =>
				document.activeElement instanceof HTMLElement &&
				document.activeElement !== document.body &&
				isFocusableElement(document.activeElement)
					? document.activeElement
					: null,
			'.turn-exchange .action-btn.primary',
			'.turn-exchange .action-btn',
			'.turn-exchange .thumb-btn',
			'#simple-main'
		]);
	}

	function handleRerun() {
		const nextModelValue = pendingModelValue;
		pendingModelValue = null;
		if (nextModelValue !== null) {
			const parsed = parseModelSelection(nextModelValue);
			if (parsed) {
				onRerun(turn.id, parsed);
				focusCardPrimaryControl();
				return;
			}
		}
		onRerun(turn.id);
		focusCardPrimaryControl();
	}
</script>

<article
	bind:this={cardEl}
	class="turn-exchange"
	data-turn-id={turn.id}
	aria-label="Recognition {index}"
>
	<div class="bubble-row user-row">
		<div class="user-bubble">
			<button
				type="button"
				class="thumb-btn"
				onclick={() => onInspectImage(turn)}
				aria-label="View full-size image for recognition {index}"
			>
				<img
					class="thumb-img"
					src={turn.imageUrl}
					alt="Uploaded math formula {index}"
					width={turn.input.width}
					height={turn.input.height}
					loading="lazy"
				/>
			</button>
			<div class="user-meta">
				<span>{turn.input.width}×{turn.input.height}</span>
				{#if turn.wasCropped}
					<span class="meta-dot" aria-hidden="true">·</span>
					<span>Cropped</span>
				{/if}
			</div>
		</div>
	</div>

	<div class="bubble-row model-row">
		<div class={['model-bubble', { error: turn.status === 'error' }]}>
			<div class="model-meta">
				<span class="model-badge">{turn.modelLabel}</span>
				{#if formattedDuration}
					<span class="duration-badge">{formattedDuration}</span>
				{/if}
			</div>

			{#if turn.status === 'running'}
				<div class="running-state">
					<p class="progress-text">{turn.progress?.message ?? 'Recognizing…'}</p>
					<div
						class="progress-track"
						role="progressbar"
						aria-label="OCR progress"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={progressPercent ?? undefined}
					>
						<div
							class={['progress-fill', { indeterminate: progressPercent === null }]}
							style:inline-size={progressPercent !== null ? `${progressPercent}%` : undefined}
						></div>
					</div>
					<div class="running-actions">
						<button type="button" class="action-btn" onclick={handleCancel}>
							<Icon name="x" size={14} />
							<span>Cancel</span>
						</button>
					</div>
				</div>
			{:else if turn.status === 'error'}
				<div class="error-state" role="alert">
					<Icon name="alert-circle" size={16} />
					<p>{turn.error ?? 'Recognition failed.'}</p>
				</div>
				<div class="action-row">
					<button type="button" class="action-btn primary" onclick={handleRetry}>
						<Icon name="refresh-cw" size={14} />
						<span>Retry</span>
					</button>
					<button type="button" class="action-btn" onclick={onOpenSettings}>
						<Icon name="sliders" size={14} />
						<span>Settings</span>
					</button>
					<button
						type="button"
						class="action-btn danger icon-only"
						onclick={handleDelete}
						aria-label="Delete recognition {index}"
						title="Delete"
					>
						<Icon name="trash-2" size={14} />
					</button>
				</div>
			{:else if turn.status === 'cancelled'}
				<p class="cancelled-text">Recognition cancelled.</p>
				<div class="action-row">
					<button type="button" class="action-btn primary" onclick={handleRetry}>
						<Icon name="refresh-cw" size={14} />
						<span>Retry</span>
					</button>
					<button
						type="button"
						class="action-btn danger icon-only"
						onclick={handleDelete}
						aria-label="Delete recognition {index}"
						title="Delete"
					>
						<Icon name="trash-2" size={14} />
					</button>
				</div>
			{:else}
				<div class="math-preview">
					{#if turn.latex.trim()}
						<MathPreview latex={turn.latex} label="Rendered formula {index}" />
					{:else}
						<p class="empty-latex">Empty LaTeX output. Edit below or retry with another model.</p>
					{/if}
				</div>

				{#if editing}
					<div class="latex-editor">
						<label class="sr-only" for={editorId}>LaTeX source for recognition {index}</label>
						<textarea
							id={editorId}
							class="latex-textarea"
							rows="3"
							spellcheck="false"
							value={turn.latex}
							oninput={(e) => onUpdateLatex(turn.id, e.currentTarget.value)}
							aria-label="LaTeX source"></textarea>
					</div>
				{/if}

				<div class="action-row">
					<button
						type="button"
						class={['action-btn', 'primary', { copied: turn.copiedMode === 'llm' }]}
						onclick={() => onCopy(turn.id, 'llm')}
						disabled={!turn.latex.trim()}
					>
						<Icon name={turn.copiedMode === 'llm' ? 'check' : 'copy'} size={14} />
						<span>{turn.copiedMode === 'llm' ? 'Copied' : 'Copy $$…$$'}</span>
					</button>

					<button
						type="button"
						class={['action-btn', { copied: turn.copiedMode === 'raw' }]}
						onclick={() => onCopy(turn.id, 'raw')}
						disabled={!turn.latex.trim()}
					>
						<Icon name={turn.copiedMode === 'raw' ? 'check' : 'copy'} size={14} />
						<span>{turn.copiedMode === 'raw' ? 'Copied' : 'Copy raw'}</span>
					</button>

					<button
						type="button"
						class={['action-btn', { active: editing }]}
						onclick={() => (editing = !editing)}
						aria-expanded={editing}
						aria-controls={editing ? editorId : undefined}
					>
						<Icon name="write" size={14} />
						<span>Edit</span>
					</button>

					<div class="rerun-group">
						<OcrModelSelect
							class="turn-model-select"
							ariaLabel="Model for recognition {index}"
							value={selectedModelValue}
							options={modelOptions}
							onchange={handleModelChange}
						/>
						<button
							type="button"
							class="action-btn icon-only"
							onclick={handleRerun}
							aria-label="Rerun recognition {index}"
							title="Rerun"
						>
							<Icon name="refresh-cw" size={14} />
						</button>
					</div>

					<button
						type="button"
						class="action-btn danger icon-only"
						onclick={handleDelete}
						aria-label="Delete recognition {index}"
						title="Delete"
					>
						<Icon name="trash-2" size={14} />
					</button>
				</div>
			{/if}
		</div>
	</div>
</article>

<style>
	.turn-exchange {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-2-5);
	}

	.bubble-row {
		display: flex;
		min-inline-size: 0;
	}

	.user-row {
		justify-content: flex-end;
	}

	.model-row {
		justify-content: flex-start;
	}

	.user-bubble {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: var(--md-sys-space-1);
		max-inline-size: min(78%, 18rem);
	}

	.thumb-btn {
		display: block;
		padding: var(--md-sys-space-1);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-medium);
		background: var(--md-sys-color-surface-container);
		cursor: zoom-in;
		overflow: hidden;
		transition: border-color var(--motion) ease;
	}

	.thumb-btn:hover {
		border-color: var(--md-sys-color-outline);
	}

	.thumb-img {
		display: block;
		max-inline-size: 100%;
		max-block-size: 11rem;
		inline-size: auto;
		block-size: auto;
		object-fit: contain;
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface);
	}

	.user-meta {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-1-5);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
	}

	.model-bubble {
		box-sizing: border-box;
		inline-size: min(100%, 40rem);
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-4);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-large);
		background: var(--md-sys-color-surface-container-lowest);
		color: var(--md-sys-color-on-surface);
		min-inline-size: 0;
	}

	.model-bubble.error {
		border-color: color-mix(
			in oklch,
			var(--md-sys-color-error) 40%,
			var(--md-sys-color-outline-variant)
		);
	}

	.model-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
	}

	.model-badge {
		font-weight: 600;
		color: var(--md-sys-color-on-surface-variant);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.duration-badge {
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		flex-shrink: 0;
	}

	.running-state {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-2);
	}

	.progress-text {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-variant);
	}

	.progress-track {
		position: relative;
		inline-size: 100%;
		block-size: 0.375rem;
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-surface-container-high);
		overflow: hidden;
	}

	.progress-fill {
		block-size: 100%;
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-secondary);
		transition: inline-size var(--motion) ease;
	}

	.progress-fill.indeterminate {
		inline-size: 40%;
		animation: progress-slide 1.2s ease-in-out infinite;
	}

	@keyframes progress-slide {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(260%);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.progress-fill.indeterminate {
			animation: none;
			inline-size: 55%;
		}
	}

	.running-actions {
		display: flex;
		justify-content: flex-end;
	}

	.error-state {
		display: flex;
		align-items: flex-start;
		gap: var(--md-sys-space-2);
		padding: var(--md-sys-space-2-5);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-error-container);
		color: var(--md-sys-color-error);
		font-size: var(--text-sm);
	}

	.error-state p {
		margin: 0;
		text-wrap: pretty;
	}

	.cancelled-text,
	.empty-latex {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-variant);
	}

	.math-preview {
		padding: var(--md-sys-space-3);
		border-radius: var(--md-sys-shape-corner-medium);
		background: var(--md-sys-color-surface-container-low);
		border: 1px solid var(--md-sys-color-outline-variant);
		min-inline-size: 0;
	}

	.math-preview :global(.katex-fallback) {
		display: block;
		overflow-x: auto;
		white-space: pre-wrap;
		word-break: break-word;
	}

	.latex-editor {
		display: flex;
		flex-direction: column;
	}

	.latex-textarea {
		box-sizing: border-box;
		inline-size: 100%;
		padding: var(--md-sys-space-2-5);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		line-height: var(--leading-normal);
		resize: vertical;
	}

	.action-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--md-sys-space-1-5);
	}

	.action-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--md-sys-space-1-5);
		min-block-size: 2.25rem;
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-3);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-xs);
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.action-btn:hover:not(:disabled) {
		background: var(--md-sys-color-surface-container-high);
		border-color: var(--md-sys-color-outline);
	}

	.action-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.action-btn.primary {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	.action-btn.primary:hover:not(:disabled) {
		opacity: 0.9;
		background: var(--md-sys-color-primary);
	}

	.action-btn.copied {
		background: var(--md-sys-color-success-container);
		border-color: color-mix(in oklch, var(--md-sys-color-success) 45%, transparent);
		color: var(--md-sys-color-success);
	}

	.action-btn.active {
		background: var(--md-sys-color-primary-container);
		border-color: var(--md-sys-color-outline);
	}

	.action-btn.danger:hover:not(:disabled) {
		background: var(--md-sys-color-error-container);
		border-color: color-mix(in oklch, var(--md-sys-color-error) 35%, transparent);
		color: var(--md-sys-color-error);
	}

	.action-btn.icon-only {
		min-inline-size: 2rem;
		padding-inline: var(--md-sys-space-1-5);
	}

	.rerun-group {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1);
		margin-inline-start: auto;
		min-inline-size: 0;
	}

	.rerun-group :global(.turn-model-select) {
		min-block-size: 2rem;
		max-inline-size: 10rem;
		padding-inline: var(--md-sys-space-2);
	}

	.sr-only {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}
</style>
