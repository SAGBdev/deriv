<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		label: string;
		class?: string;
		children: Snippet;
	}

	let { label, class: className = '', children }: Props = $props();
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class={['scrollable-math', className]} role="region" aria-label={label} tabindex="0">
	{@render children()}
</div>

<style>
	.scrollable-math {
		position: relative;
		overflow-x: auto;
		max-inline-size: 100%;
		min-inline-size: 0;
	}

	.scrollable-math:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 2px;
	}

	.scrollable-math :global(.katex-display) {
		margin: 0;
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
