<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	type EngineId = 'onnx' | 'ollama' | 'byok';

	interface EngineOption {
		id: EngineId;
		label: string;
		badge: string;
		status: string;
		cached?: boolean;
		runtime: string;
		detail: string;
	}

	const ENGINES: readonly EngineOption[] = [
		{
			id: 'onnx',
			label: 'In-Browser ONNX',
			badge: 'Default',
			status: 'Cached · Web Worker',
			cached: true,
			runtime: 'Web Worker · Cached in browser',
			detail:
				'Small, purpose-built math models run off-main-thread for near-instant feedback with zero backend round-trips.'
		},
		{
			id: 'ollama',
			label: 'Local Ollama',
			badge: 'Your machine',
			status: 'Local GPU · HTTP',
			runtime: 'Direct HTTP · localhost:11434',
			detail:
				'Point directly at a vision model running on your own machine when you want local GPU speed on heavier formulas.'
		},
		{
			id: 'byok',
			label: 'BYOK (Gemini / OpenAI)',
			badge: 'Cloud',
			status: 'Direct API key',
			runtime: 'Direct API · Key in localStorage',
			detail:
				'Bring your own API key when you want larger cloud models for dense multi-line pages or messy scans.'
		}
	];

	let selectedId = $state<EngineId>('onnx');
	const activeEngine = $derived(ENGINES.find((e) => e.id === selectedId) ?? ENGINES[0]);
</script>

<section class="engine-tile" aria-labelledby="engine-tile-heading">
	<div class="tile-head">
		<div class="tile-title-group">
			<span class="step-index">03</span>
			<span class="engine-pill">
				<span class="cached-dot" aria-hidden="true"></span>
				<span>Engines</span>
			</span>
			<h2 id="engine-tile-heading" class="tile-heading">Compute close to you</h2>
		</div>
		<span class="override-note">Override per capture</span>
	</div>

	<div
		class="engine-grid"
		role="radiogroup"
		aria-label="OCR engine modes"
		aria-orientation="vertical"
	>
		{#each ENGINES as engine, index (engine.id)}
			<button
				type="button"
				role="radio"
				aria-checked={selectedId === engine.id}
				tabindex={selectedId === engine.id ? 0 : -1}
				class={['engine-card', { active: selectedId === engine.id, cached: engine.cached }]}
				onclick={() => (selectedId = engine.id)}
				onkeydown={(e) =>
					handleRovingKeydown(e, {
						currentIndex: index,
						count: ENGINES.length,
						orientation: 'vertical',
						onSelect: (next) => {
							selectedId = ENGINES[next].id;
						}
					})}
			>
				<div class="engine-card-top">
					<span class="radio-dot" aria-hidden="true"></span>
					<span class="engine-badge">{engine.badge}</span>
				</div>

				<div class="engine-card-body">
					<span class="engine-name">{engine.label}</span>
					<span class="engine-sub">
						{#if engine.cached}
							<span class="cached-dot" aria-hidden="true"></span>
						{/if}
						<span>{engine.status}</span>
					</span>
				</div>
			</button>
		{/each}
	</div>

	<div class="engine-detail">
		<div class="detail-head">
			<span class="engine-icon" aria-hidden="true">
				<Icon name="sigma" size={13} />
			</span>
			<span class="runtime-tag">{activeEngine.runtime}</span>
		</div>
		<p class="detail-copy">{activeEngine.detail}</p>
	</div>
</section>

<style>
	.engine-tile {
		box-sizing: border-box;
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: calc(var(--space-4) * 1.1);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-lg);
	}

	.tile-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.tile-title-group {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.step-index {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-fg-subtle);
	}

	.engine-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: var(--color-success-subtle);
		color: var(--color-success);
		font-size: var(--text-xs);
		font-weight: 560;
		border: 1px solid color-mix(in oklch, var(--color-success) 26%, transparent);
	}

	.cached-dot {
		inline-size: 0.4375rem;
		block-size: 0.4375rem;
		border-radius: var(--radius-pill);
		background: var(--color-success);
		flex-shrink: 0;
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.override-note {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.engine-grid {
		flex: 1 1 auto;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr));
		gap: var(--space-2-5);
	}

	.engine-card {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 6.25rem;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		color: var(--color-fg-muted);
		text-align: start;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.engine-card:hover {
		color: var(--color-fg);
		border-color: var(--color-border);
	}

	.engine-card.active {
		background: var(--color-bg-muted);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
	}

	.engine-card.active.cached {
		background: color-mix(in oklab, var(--color-success-subtle) 42%, var(--color-bg));
		border-color: color-mix(in oklch, var(--color-success) 52%, var(--color-border));
	}

	.engine-card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.radio-dot {
		inline-size: 0.625rem;
		block-size: 0.625rem;
		border-radius: var(--radius-pill);
		border: 1.5px solid var(--color-border-control);
		flex-shrink: 0;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.engine-card.active .radio-dot {
		background: var(--color-accent);
		border-color: var(--color-accent);
	}

	.engine-card.active.cached .radio-dot {
		background: var(--color-success);
		border-color: var(--color-success);
	}

	.engine-badge {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--color-fg-subtle);
	}

	.engine-card-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.engine-name {
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.engine-sub {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--color-fg-muted);
	}

	.engine-detail {
		display: grid;
		gap: var(--space-1-5);
		padding: var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.detail-head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.engine-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 1.375rem;
		block-size: 1.375rem;
		border-radius: var(--radius-xs);
		background: var(--color-bg-muted);
		color: var(--color-fg);
		border: 1px solid var(--color-border-subtle);
	}

	.runtime-tag {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg);
		font-weight: 560;
	}

	.detail-copy {
		margin: 0;
		font-size: var(--text-xs);
		line-height: 1.5;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}
</style>
