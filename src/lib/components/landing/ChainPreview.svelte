<script lang="ts">
	import katex from 'katex';
	import 'katex/dist/katex.min.css';

	type OutputFormat = 'aligned' | 'gather' | 'markdown';

	const FORMAT_LABELS: Record<OutputFormat, string> = {
		aligned: 'aligned',
		gather: 'gather',
		markdown: 'markdown'
	};

	const SNIPPETS: Record<OutputFormat, string> = {
		aligned: `\\begin{aligned}
  f(x) &= x^3 - 3x + 2 \\\\
  f'(x) &= 3x^2 - 3 \\quad \\text{\\% differentiate}
\\end{aligned}`,
		gather: `\\begin{gather}
  f(x) = x^3 - 3x + 2 \\\\
  f'(x) = 3x^2 - 3
\\end{gather}`,
		markdown: `$$
f(x) = x^3 - 3x + 2
$$
% differentiate
$$
f'(x) = 3x^2 - 3
$$`
	};

	let format = $state<OutputFormat>('aligned');

	const step1Html = katex.renderToString('f(x) = x^3 - 3x + 2', {
		displayMode: false,
		throwOnError: false,
		strict: false
	});
	const step2Html = katex.renderToString("f'(x) = 3x^2 - 3", {
		displayMode: false,
		throwOnError: false,
		strict: false
	});
</script>

<div class="chain-showcase">
	<div class="chain-nodes">
		<div class="step-card">
			<span class="step-tag">Capture 1</span>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			<div class="step-math">{@html step1Html}</div>
		</div>

		<div class="chain-connector" aria-hidden="true">
			<span class="connector-line"></span>
			<span class="connector-label">differentiate</span>
		</div>

		<div class="step-card">
			<span class="step-tag">Capture 2</span>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			<div class="step-math">{@html step2Html}</div>
		</div>
	</div>

	<div class="chain-export">
		<div class="export-header">
			<span class="export-title">Combined export</span>
			<div class="format-group" role="radiogroup" aria-label="Chain export format">
				{#each ['aligned', 'gather', 'markdown'] as const as fmt (fmt)}
					<button
						type="button"
						role="radio"
						aria-checked={format === fmt}
						class={['fmt-btn', { active: format === fmt }]}
						onclick={() => (format = fmt)}
					>
						{FORMAT_LABELS[fmt]}
					</button>
				{/each}
			</div>
		</div>
		<pre class="snippet"><code>{SNIPPETS[format]}</code></pre>
	</div>
</div>

<style>
	.chain-showcase {
		box-sizing: border-box;
		min-inline-size: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
		gap: var(--space-4);
		padding: var(--space-4);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sheet);
		box-shadow: var(--shadow-sheet);
	}

	.chain-nodes {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0;
	}

	.step-card {
		min-inline-size: 0;
		display: grid;
		gap: var(--space-1);
		padding-inline: var(--space-3-5);
		padding-block: var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}

	.step-tag {
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-chain);
	}

	.step-math {
		color: var(--color-fg);
		overflow-x: auto;
	}

	.chain-connector {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding-inline-start: var(--space-4);
		padding-block: var(--space-1-5);
	}

	.connector-line {
		inline-size: 2px;
		block-size: 1.5rem;
		background: var(--color-chain);
		border-radius: var(--radius-pill);
	}

	.connector-label {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.chain-export {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2-5);
	}

	.export-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.export-title {
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-fg-subtle);
	}

	.format-group {
		display: inline-flex;
		gap: var(--space-0-5);
		padding: var(--space-0-5);
		background: var(--color-bg-muted);
		border-radius: var(--radius-md);
	}

	.fmt-btn {
		min-block-size: 1.75rem;
		padding-inline: var(--space-2);
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--color-fg-muted);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		cursor: pointer;
	}

	.fmt-btn:hover {
		color: var(--color-fg);
	}

	.fmt-btn.active {
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		border-color: var(--color-border-subtle);
	}

	.snippet {
		box-sizing: border-box;
		margin: 0;
		max-inline-size: 100%;
		flex: 1 1 auto;
		padding: var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		font-size: var(--text-xs);
		line-height: 1.6;
		color: var(--color-fg-muted);
		overflow-x: auto;
	}

	.snippet code {
		background: transparent;
		padding: 0;
	}
</style>
