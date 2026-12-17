<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	type EngineId = 'onnx' | 'ollama' | 'byok';

	interface EngineOption {
		id: EngineId;
		label: string;
		badge: string;
		runtime: string;
		detail: string;
	}

	const ENGINES: readonly EngineOption[] = [
		{
			id: 'onnx',
			label: 'In-Browser ONNX',
			badge: 'Default',
			runtime: 'Web Worker · Cached in browser',
			detail:
				'Small, purpose-built math models run off-main-thread for near-instant feedback with zero backend round-trips.'
		},
		{
			id: 'ollama',
			label: 'Local Ollama',
			badge: 'Your machine',
			runtime: 'Direct HTTP · localhost:11434',
			detail:
				'Point directly at a vision model running on your own machine when you want local GPU speed on heavier formulas.'
		},
		{
			id: 'byok',
			label: 'BYOK (Gemini / OpenAI)',
			badge: 'Cloud',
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
			<span class="engine-icon" aria-hidden="true">
				<Icon name="sigma" size={14} />
			</span>
			<h2 id="engine-tile-heading" class="tile-heading">Compute close to you</h2>
		</div>
		<span class="override-note">Override per capture</span>
	</div>

	<div
		class="engine-list"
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
				class={['engine-row', { active: selectedId === engine.id }]}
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
				<span class="radio-dot" aria-hidden="true"></span>
				<span class="engine-name">{engine.label}</span>
				<span class="engine-badge">{engine.badge}</span>
			</button>
		{/each}
	</div>

	<div class="engine-detail">
		<span class="runtime-tag">{activeEngine.runtime}</span>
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
		padding: var(--space-4);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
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

	.engine-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 1.5rem;
		block-size: 1.5rem;
		border-radius: var(--radius-sm);
		background: var(--color-bg-muted);
		color: var(--color-fg);
		border: 1px solid var(--color-border-subtle);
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

	.engine-list {
		display: grid;
		gap: var(--space-2);
	}

	.engine-row {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 2.5rem;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		text-align: start;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.engine-row:hover {
		color: var(--color-fg);
		border-color: var(--color-border);
	}

	.engine-row.active {
		background: var(--color-bg-muted);
		border-color: var(--color-border-strong);
		color: var(--color-fg);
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

	.engine-row.active .radio-dot {
		background: var(--color-accent);
		border-color: var(--color-accent);
	}

	.engine-name {
		flex: 1 1 auto;
		min-inline-size: 0;
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.engine-badge {
		flex-shrink: 0;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.engine-detail {
		margin-block-start: auto;
		display: grid;
		gap: var(--space-1);
		padding-inline: var(--space-3);
		padding-block: var(--space-2-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.runtime-tag {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg);
		font-weight: 500;
	}

	.detail-copy {
		margin: 0;
		font-size: var(--text-xs);
		line-height: 1.5;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}
</style>
