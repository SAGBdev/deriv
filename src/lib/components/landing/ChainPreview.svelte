<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { CHAIN_PREVIEW_KATEX_HTML } from 'virtual:landing-katex';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	type OutputFormat = 'aligned' | 'gather' | 'markdown';

	const FORMATS: readonly OutputFormat[] = ['aligned', 'gather', 'markdown'];

	const SNIPPETS: Record<OutputFormat, string> = {
		aligned: `\\begin{aligned}
  f(x) &= x^3 - 3x + 2 \\\\
  f'(x) &= 3x^2 - 3 \\; \\text{(diff)}
\\end{aligned}`,
		gather: `\\begin{gather}
  f(x) = x^3 - 3x + 2 \\\\
  f'(x) = 3x^2 - 3
\\end{gather}`,
		markdown: `$$
f(x) = x^3 - 3x + 2
$$
% diff
$$
f'(x) = 3x^2 - 3
$$`
	};

	let format = $state<OutputFormat>('aligned');
	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	const step1Html = CHAIN_PREVIEW_KATEX_HTML.step1;
	const step2Html = CHAIN_PREVIEW_KATEX_HTML.step2;

	async function copyChain(): Promise<void> {
		try {
			await navigator.clipboard.writeText(SNIPPETS[format]);
			copied = true;
			announcePolite(`Copied ${format} chain snippet to clipboard.`);
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
			}, 1600);
		} catch {
			copied = false;
		}
	}
</script>

<section class="chain-tile" aria-labelledby="chain-tile-heading">
	<div class="tile-head">
		<div class="tile-title-group">
			<span class="step-index">02</span>
			<span class="chain-pill">
				<Icon name="link-2" size={13} />
				<span>Link</span>
				<kbd>L</kbd>
			</span>
			<h2 id="chain-tile-heading" class="tile-heading">Derivation chains</h2>
		</div>

		<div class="format-group" role="radiogroup" aria-label="Chain export format">
			{#each FORMATS as fmt, index (fmt)}
				<button
					type="button"
					role="radio"
					aria-checked={format === fmt}
					tabindex={format === fmt ? 0 : -1}
					class={['fmt-btn', { active: format === fmt }]}
					onclick={() => {
						format = fmt;
						copied = false;
					}}
					onkeydown={(e) =>
						handleRovingKeydown(e, {
							currentIndex: index,
							count: FORMATS.length,
							orientation: 'horizontal',
							onSelect: (next) => {
								format = FORMATS[next];
								copied = false;
							}
						})}
				>
					{fmt}
				</button>
			{/each}
		</div>
	</div>

	<div class="chain-canvas">
		<div class="chain-nodes">
			<div class="step-card step-1">
				<span class="step-tag">Step 1</span>
				<ScrollableMath class="step-math" label="Step 1 formula">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html step1Html}
				</ScrollableMath>
			</div>

			<div class="chain-connector">
				<svg class="curve-arrow" viewBox="0 0 120 38" fill="none" aria-hidden="true">
					<path
						d="M 24 2 C 26 22, 62 16, 78 31"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
					/>
					<path d="M 71 31 L 82 35 L 79 24 Z" fill="currentColor" />
				</svg>
				<span class="connector-pill">differentiate</span>
			</div>

			<div class="step-card step-2">
				<span class="step-tag">Step 2</span>
				<ScrollableMath class="step-math" label="Step 2 formula">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html step2Html}
				</ScrollableMath>
			</div>
		</div>
	</div>

	<div class="export-card">
		<div class="export-head">
			<span class="export-label">Combined export · <code>{format}</code></span>
			<button
				type="button"
				class={['copy-btn', { copied }]}
				onclick={() => void copyChain()}
				aria-label={copied ? 'Chain snippet copied' : `Copy ${format} chain snippet`}
			>
				<Icon name={copied ? 'check' : 'copy'} size={12} />
				<span>{copied ? 'Copied' : 'Copy'}</span>
			</button>
		</div>
		<ScrollableMath class="export-code" label="Combined LaTeX export snippet">
			<pre><code>{SNIPPETS[format]}</code></pre>
		</ScrollableMath>
	</div>
</section>

<style>
	.chain-tile {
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

	.chain-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: var(--color-chain-subtle);
		color: var(--color-chain);
		font-size: var(--text-xs);
		font-weight: 560;
		border: 1px solid color-mix(in oklch, var(--color-chain) 26%, transparent);
	}

	.chain-pill kbd {
		background: var(--color-bg-subtle);
		border-color: color-mix(in oklch, var(--color-chain) 28%, transparent);
		color: var(--color-chain);
		font-size: var(--text-xs);
		padding: 0 var(--space-1);
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.format-group {
		display: inline-flex;
		gap: var(--space-0-5);
		padding: var(--space-0-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.fmt-btn {
		min-block-size: 1.625rem;
		padding-inline: var(--space-2);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.fmt-btn:hover {
		color: var(--color-fg);
	}

	.fmt-btn.active {
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		border-color: var(--color-border-subtle);
	}

	/* Mini dot-grid canvas showing staggered rounded capture nodes + curved violet arrow */
	.chain-canvas {
		padding: var(--space-3-5);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1.25rem 1.25rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.chain-nodes {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.step-card {
		max-inline-size: 82%;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding-inline: var(--space-3);
		padding-block: var(--space-2);
		background: var(--color-bg-subtle);
		border: 1.5px dashed color-mix(in oklch, var(--color-chain) 55%, var(--color-border));
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sheet);
	}

	.step-1 {
		align-self: flex-start;
	}

	.step-2 {
		align-self: flex-end;
		border-style: solid;
		border-color: color-mix(in oklch, var(--color-chain) 60%, var(--color-border));
	}

	.step-tag {
		flex-shrink: 0;
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		font-weight: 600;
		color: var(--color-chain);
	}

	.step-card :global(.step-math) {
		min-block-size: 1.75rem;
		display: flex;
		align-items: center;
		font-size: 0.95rem;
	}

	.chain-connector {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		color: var(--color-chain);
		margin-block: -0.125rem;
	}

	.curve-arrow {
		inline-size: 6.5rem;
		block-size: 2.125rem;
		flex-shrink: 0;
	}

	.connector-pill {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-inline: var(--space-2-5);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: var(--color-chain-subtle);
		color: var(--color-chain);
		border: 1px solid color-mix(in oklch, var(--color-chain) 32%, transparent);
	}

	.export-card {
		margin-block-start: auto;
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
		padding: var(--space-2-5) var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.export-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.export-label {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.export-label code {
		font-family: var(--font-mono);
		color: var(--color-fg-muted);
	}

	.copy-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-block-size: max(1.5rem, 24px);
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xs);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
	}

	.copy-btn:hover {
		background: var(--color-bg-muted);
	}

	.copy-btn.copied {
		background: var(--color-success-subtle);
		border-color: color-mix(in oklch, var(--color-success) 45%, transparent);
		color: var(--color-success);
	}

	.export-card :global(.export-code pre) {
		margin: 0;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		line-height: 1.45;
		color: var(--color-fg-muted);
	}
</style>
