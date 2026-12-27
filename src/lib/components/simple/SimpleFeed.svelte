<script module lang="ts">
	import { createLazyComponent, loadLazyWhen } from '#lib/ui/lazy-component.svelte.ts';

	const simpleTurnCard = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('./SimpleTurnCard.svelte')
			: Promise.reject(new Error('SimpleTurnCard is client-only'))
	);
</script>

<script lang="ts">
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { restoreFocusAfterTick, type FocusCandidate } from '#lib/a11y/focus.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { SAMPLE_MATH_IMAGES, type SampleMathImage } from '#lib/ocr/samples.ts';
	import type { ActiveOnnxCacheStatus } from '#lib/ocr/cache-store.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import type { SimpleCopyMode, SimpleTurn } from '#lib/simple/types.ts';

	interface Props {
		turns: readonly SimpleTurn[];
		activeModelValue: string;
		modelOptions: readonly OcrModelOption[];
		activeModelCacheStatus?: ActiveOnnxCacheStatus | null;
		loadingSampleId?: string | null;
		preloadTurnCard?: boolean;
		onInspectImage: (turn: SimpleTurn) => void;
		onCancel: (turnId: string) => void;
		onUpdateLatex: (turnId: string, latex: string) => void;
		onCopy: (turnId: string, mode: SimpleCopyMode) => void;
		onRerun: (turnId: string, modelOverride?: OcrModelSelection | null) => void;
		onDelete: (turnId: string) => void;
		onOpenSettings: () => void;
		onTrySample: (sample: SampleMathImage) => void;
	}

	let {
		turns,
		activeModelValue,
		modelOptions,
		activeModelCacheStatus = null,
		loadingSampleId = null,
		preloadTurnCard = false,
		onInspectImage,
		onCancel,
		onUpdateLatex,
		onCopy,
		onRerun,
		onDelete,
		onOpenSettings,
		onTrySample
	}: Props = $props();

	const sampleHeadingId = $props.id();
	const focusRegistry = useFocusRegistry();

	let feedEl = $state<HTMLElement | null>(null);
	let previousCount = 0;
	let previousCardLoaded = false;

	loadLazyWhen(
		simpleTurnCard,
		() => turns.length > 0,
		() => {},
		'Could not load result card. Check your connection and try again.'
	);

	$effect(() => {
		if (preloadTurnCard && !simpleTurnCard.Component) {
			void simpleTurnCard.load().catch(() => {
				// Swallowed during preload; loadLazyWhen retries and shows an error toast if a turn renders.
			});
		}
	});

	$effect(() => {
		const count = turns.length;
		const cardLoaded = simpleTurnCard.Component !== null;
		const shouldScroll = count > previousCount || (count > 0 && cardLoaded && !previousCardLoaded);
		if (shouldScroll && feedEl) {
			feedEl.scrollTo({
				top: feedEl.scrollHeight,
				behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
			});
		}
		previousCount = count;
		previousCardLoaded = cardLoaded;
	});

	function handleDeleteTurn(turnId: string) {
		const deletedIndex = turns.findIndex((t) => t.id === turnId);
		const neighbor =
			deletedIndex >= 0 ? (turns[deletedIndex + 1] ?? turns[deletedIndex - 1] ?? null) : null;
		onDelete(turnId);

		const candidates: FocusCandidate[] = [];
		if (neighbor) {
			candidates.push(
				focusTarget('simple-turn-primary', neighbor.id),
				focusTarget('simple-turn-action', neighbor.id),
				focusTarget('simple-turn-thumb', neighbor.id)
			);
		}
		candidates.push(() => feedEl, focusTarget('simple-composer-btn'));
		void restoreFocusAfterTick(candidates, { registry: focusRegistry });
	}
</script>

<main
	id="simple-main"
	class="simple-feed"
	bind:this={feedEl}
	{@attach focusRegistry?.attach('simple-main')}
	tabindex="-1"
>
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
				<li class="ui-badge">
					<Icon name="camera" size={14} />
					<span>Camera or gallery below</span>
				</li>
				<li class="ui-badge">
					<Icon name="crop" size={14} />
					<span>Optional area crop</span>
				</li>
				<li class="ui-badge">
					<Icon name="copy" size={14} />
					<span>1-tap <code>$$…$$</code> copy</span>
				</li>
				{#if activeModelCacheStatus && activeModelCacheStatus.supported && activeModelCacheStatus.checked}
					{#if activeModelCacheStatus.cached}
						<li class="ui-badge hint-cached">
							<Icon name="check" size={14} />
							<span>{activeModelCacheStatus.name} cached · Ready offline</span>
						</li>
					{:else}
						<li class="ui-badge">
							<Icon name="download" size={14} />
							<span>First run downloads {activeModelCacheStatus.sizeHint} once</span>
						</li>
					{/if}
				{/if}
			</ul>
			<section class="sample-section" aria-labelledby={sampleHeadingId}>
				<h2 id={sampleHeadingId} class="ui-label sample-heading">Try a sample</h2>
				<div class="sample-grid">
					{#each SAMPLE_MATH_IMAGES as sample (sample.id)}
						<button
							type="button"
							class="sample-card"
							disabled={loadingSampleId !== null}
							onclick={() => onTrySample(sample)}
							aria-label="Try sample: {sample.label}"
						>
							<img
								class="sample-thumb"
								src={sample.src}
								alt=""
								width="320"
								height="110"
								loading="lazy"
							/>
							<span class="sample-caption">{sample.label}</span>
						</button>
					{/each}
				</div>
			</section>
			<p class="ephemeral-note">In-memory only — clears automatically when you reload.</p>
		</section>
	{:else}
		<h1 class="sr-only">Quick math OCR</h1>
		<div class="feed-list">
			{#if simpleTurnCard.Component}
				{@const SimpleTurnCard = simpleTurnCard.Component}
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
						onDelete={handleDeleteTurn}
						{onOpenSettings}
					/>
				{/each}
			{/if}
		</div>
	{/if}
</main>

<style>
	.simple-feed {
		flex: 1 1 auto;
		min-block-size: 0;
		overflow-y: auto;
		padding-block: var(--md-sys-space-6);
		padding-inline: var(--md-sys-space-4);
		display: flex;
		flex-direction: column;
	}

	.feed-list {
		inline-size: min(100%, 46rem);
		margin-inline: auto;
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-5);
	}

	.empty-state {
		margin: auto;
		inline-size: min(100%, 28rem);
		max-inline-size: 100%;
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-4);
	}

	.empty-icon {
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
		border-radius: var(--md-sys-shape-corner-large);
		border: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface);
	}

	.empty-state h1 {
		margin: 0;
		font-size: clamp(1.375rem, 1.15rem + 0.9vw, 1.75rem);
		font-weight: 600;
		line-height: var(--leading-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.empty-lead {
		margin: 0;
		max-inline-size: 38ch;
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-variant);
		text-wrap: pretty;
	}

	.empty-hints {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--md-sys-space-2);
	}

	.empty-hints li {
		gap: var(--md-sys-space-1-5);
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-2-5);
		border: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface-variant);
		font-weight: 400;
	}

	.empty-hints li.hint-cached {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
		border-color: color-mix(in oklch, var(--md-sys-color-success) 28%, transparent);
		font-weight: 500;
	}

	.ephemeral-note {
		margin: 0;
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
	}

	.sample-section {
		inline-size: 100%;
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-2);
		padding-block-start: var(--md-sys-space-2);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
	}

	.sample-heading {
		margin: 0;
	}

	.sample-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--md-sys-space-2);
	}

	.sample-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		padding: var(--md-sys-space-3);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-medium);
		background: var(--md-sys-color-surface-container-lowest);
		color: var(--md-sys-color-on-surface);
		cursor: pointer;
		transition:
			border-color var(--motion) ease,
			background-color var(--motion) ease,
			transform var(--motion) ease;
	}

	.sample-card:hover:not(:disabled) {
		border-color: var(--md-sys-color-outline-strong);
		background: var(--md-sys-color-surface);
	}

	.sample-card:active:not(:disabled) {
		transform: scale(0.985);
	}

	.sample-card:disabled {
		opacity: 0.5;
		cursor: wait;
	}

	.sample-thumb {
		display: block;
		inline-size: 100%;
		block-size: auto;
		aspect-ratio: 640 / 220;
		object-fit: contain;
		border-radius: var(--md-sys-shape-corner-extra-small);
		border: 1px solid var(--md-sys-color-outline-variant);
	}

	.sample-caption {
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--md-sys-color-on-surface-variant);
	}
</style>
