<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import type { SimpleCopyMode, SimpleTurn } from '#lib/simple/types.ts';
	import SimpleTurnCard from './SimpleTurnCard.svelte';

	interface Props {
		turns: readonly SimpleTurn[];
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
		turns,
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

	let feedEl = $state<HTMLElement | null>(null);
	let previousCount = 0;

	$effect(() => {
		const count = turns.length;
		if (count > previousCount && feedEl) {
			feedEl.scrollTo({
				top: feedEl.scrollHeight,
				behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
			});
		}
		previousCount = count;
	});
</script>

<main id="simple-main" class="simple-feed" bind:this={feedEl} tabindex="-1">
	{#if turns.length === 0}
		<section class="empty-state" aria-labelledby="simple-empty-title">
			<div class="empty-icon" aria-hidden="true">
				<Icon name="sigma" size={28} />
			</div>
			<h1 id="simple-empty-title">Quick math OCR</h1>
			<p class="empty-lead">
				Snap a photo, upload an image, or paste a screenshot. Send the entire picture in one tap or
				drag to crop a specific equation.
			</p>
			<ul class="empty-hints" aria-label="Session details">
				<li>
					<Icon name="camera" size={14} />
					<span>Camera or gallery below</span>
				</li>
				<li>
					<Icon name="crop" size={14} />
					<span>Optional area crop</span>
				</li>
				<li>
					<Icon name="copy" size={14} />
					<span>1-tap <code>$$…$$</code> copy</span>
				</li>
			</ul>
			<p class="ephemeral-note">In-memory only — clears automatically when you reload.</p>
		</section>
	{:else}
		<h1 class="sr-only">Quick math OCR</h1>
		<div class="feed-list">
			{#each turns as turn, idx (turn.id)}
				<SimpleTurnCard
					{turn}
					index={idx + 1}
					{activeModelValue}
					{modelOptions}
					{onInspectImage}
					{onCancel}
					{onUpdateLatex}
					{onCopy}
					{onRerun}
					{onDelete}
					{onOpenSettings}
				/>
			{/each}
		</div>
	{/if}
</main>

<style>
	.simple-feed {
		flex: 1 1 auto;
		min-block-size: 0;
		overflow-y: auto;
		padding-block: var(--space-4);
		padding-inline: var(--space-3);
		display: flex;
		flex-direction: column;
	}

	.feed-list {
		inline-size: min(100%, 46rem);
		margin-inline: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.empty-state {
		margin: auto;
		inline-size: min(100%, 28rem);
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: var(--space-3);
		padding: var(--space-4);
	}

	.empty-icon {
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
		border-radius: var(--radius-sheet);
		border: 1px solid var(--color-border);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
	}

	.empty-state h1 {
		margin: 0;
		font-size: clamp(1.375rem, 1.15rem + 0.9vw, 1.75rem);
		font-weight: 650;
		line-height: var(--leading-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.empty-lead {
		margin: 0;
		max-inline-size: 38ch;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.empty-hints {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--space-2);
	}

	.empty-hints li {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-block: var(--space-1);
		padding-inline: var(--space-2-5);
		border-radius: var(--radius-pill);
		border: 1px solid var(--color-border-subtle);
		background: var(--color-bg-subtle);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.ephemeral-note {
		margin: 0;
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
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
