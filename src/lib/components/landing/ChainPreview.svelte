<script lang="ts">
	import 'katex/dist/katex.min.css';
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

	<div class="chain-body">
		<div class="chain-nodes">
			<div class="step-card">
				<span class="step-tag">Step 1</span>
				<ScrollableMath class="step-math" label="Step 1 formula">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html step1Html}
				</ScrollableMath>
			</div>

			<div class="chain-connector">
				<svg class="arrow-svg" viewBox="0 0 16 24" fill="none" aria-hidden="true">
					<path
						d="M8 1v19M4 16l4 5 4-5"
						stroke="currentColor"
						stroke-width="1.75"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<span class="connector-pill">differentiate</span>
			</div>

			<div class="step-card">
				<span class="step-tag">Step 2</span>
				<ScrollableMath class="step-math" label="Step 2 formula">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html step2Html}
				</ScrollableMath>
			</div>
		</div>

		<div class="chain-export">
			<div class="export-bar">
				<span class="export-label">Combined copy</span>
				<button
					type="button"
					class={['copy-btn', { copied }]}
					onclick={() => void copyChain()}
					aria-label={copied ? 'Chain copied' : 'Copy chain export'}
				>
					<Icon name={copied ? 'check' : 'copy'} size={12} />
					<span>{copied ? 'Copied' : 'Copy'}</span>
				</button>
			</div>
			<ScrollableMath class="snippet-scroll" label="Combined LaTeX export snippet">
				<pre class="snippet"><code>{SNIPPETS[format]}</code></pre>
			</ScrollableMath>
		</div>
	</div>
</section>

<style>
	.chain-tile {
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
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	.chain-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-sm);
		background: var(--color-chain-subtle);
		color: var(--color-chain);
		font-size: var(--text-xs);
		font-weight: 500;
		border: 1px solid color-mix(in oklch, var(--color-chain) 28%, transparent);
	}

	.chain-pill kbd {
		background: var(--color-bg-subtle);
		border-color: color-mix(in oklch, var(--color-chain) 30%, transparent);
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
		background: var(--color-bg-muted);
		border-radius: var(--radius-md);
	}

	.fmt-btn {
		min-block-size: 1.625rem;
		padding-inline: var(--space-2);
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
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

	.chain-body {
		flex: 1 1 auto;
		min-inline-size: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
		gap: var(--space-3);
		align-items: stretch;
	}

	.chain-nodes {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		justify-content: center;
	}

	.step-card {
		min-inline-size: 0;
		display: grid;
		gap: var(--space-0-5);
		padding-inline: var(--space-3);
		padding-block: var(--space-2);
		background: var(--color-bg);
		border: 1px solid color-mix(in oklch, var(--color-chain) 35%, var(--color-border));
		border-radius: var(--radius-md);
	}

	.step-tag {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-chain);
	}

	.step-card :global(.step-math) {
		color: var(--color-fg);
		font-size: var(--text-sm);
	}

	.chain-connector {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding-inline-start: var(--space-3);
		padding-block: var(--space-1);
		color: var(--color-chain);
	}

	.arrow-svg {
		inline-size: 1rem;
		block-size: 1.5rem;
		flex-shrink: 0;
	}

	.connector-pill {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: var(--color-chain-subtle);
		color: var(--color-chain);
		border: 1px solid color-mix(in oklch, var(--color-chain) 24%, transparent);
	}

	.chain-export {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
		padding: var(--space-2-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.export-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.export-label {
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-fg-subtle);
	}

	.copy-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-block-size: 1.5rem;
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
		border-color: var(--color-success);
		color: var(--color-success);
	}

	.chain-export :global(.snippet-scroll) {
		flex: 1 1 auto;
		max-inline-size: 100%;
	}

	.snippet {
		box-sizing: border-box;
		margin: 0;
		font-size: var(--text-xs);
		line-height: 1.55;
		color: var(--color-fg-muted);
		white-space: pre-wrap;
	}

	.snippet code {
		background: transparent;
		padding: 0;
	}
</style>
