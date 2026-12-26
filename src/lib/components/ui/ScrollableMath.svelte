<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	interface Props {
		label: string;
		class?: string;
		error?: string | null;
		errorId?: string;
		source?: string;
		children: Snippet;
	}

	let { label, class: className = '', error = null, errorId, source, children }: Props = $props();
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class={['scrollable-math', className]} role="region" aria-label={label} tabindex="0">
	{#if error}
		<div class="math-error" id={errorId}>
			<div class="math-error-header">
				<Icon name="alert-circle" size={14} />
				<span class="math-error-label">LaTeX parse error</span>
			</div>
			<p class="math-error-message">{error}</p>
			{#if source?.trim()}
				<code class="math-error-source">{source}</code>
			{/if}
		</div>
	{:else}
		{@render children()}
	{/if}
</div>

<style>
	.scrollable-math {
		position: relative;
		overflow-x: auto;
		max-inline-size: 100%;
		min-inline-size: 0;
	}

	.scrollable-math :global(.katex-display) {
		margin: 0;
	}

	.scrollable-math :global(.katex-error) {
		color: var(--md-sys-color-error);
	}

	.math-error {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
		inline-size: 100%;
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-2-5);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-error-container);
		color: var(--md-sys-color-error);
		font-size: var(--text-xs);
		line-height: var(--leading-normal);
		text-align: start;
	}

	.math-error-header {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		font-weight: 600;
	}

	.math-error-message {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.math-error-source {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--md-sys-color-error);
		background: transparent;
		padding: 0;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.scrollable-math :global(.katex-mathml) {
		position: absolute;
		inset-block-start: 0;
		inset-inline-start: 0;
		inline-size: 1px;
		block-size: 1px;
		padding: 0;
		margin: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}
</style>
