<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		sidebarThin: boolean;
		theme: 'light' | 'dark';
		title?: string;
		rail: Snippet;
		stage: Snippet;
		inspector?: Snippet;
		overlays?: Snippet;
	}

	let {
		sidebarThin,
		theme,
		title = 'Deriv math workspace',
		rail,
		stage,
		inspector,
		overlays
	}: Props = $props();
</script>

<div class={['workspace', { 'sidebar-thin': sidebarThin }]} data-theme={theme}>
	<a class="skip-link" href="#workspace-main">Skip to main canvas</a>
	<h1 class="sr-only">{title}</h1>
	{@render rail()}
	{@render stage()}
	{@render inspector?.()}
	{@render overlays?.()}
</div>

<style>
	.skip-link {
		position: fixed;
		inset-block-start: var(--space-3);
		inset-inline-start: var(--space-3);
		z-index: 100;
		padding-inline: var(--space-3);
		padding-block: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		text-decoration: none;
		transform: translateY(-200%);
	}

	.skip-link:focus-visible {
		transform: translateY(0);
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

	.workspace {
		position: relative;
		inline-size: 100%;
		block-size: 100dvh;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		user-select: none;
		color: var(--color-fg);
		background: var(--color-shell);
	}

	@media (min-width: 48rem) {
		.workspace {
			--sidebar-width: var(--sidebar-width-wide);
			flex-direction: row;
		}

		.workspace.sidebar-thin {
			--sidebar-width: var(--sidebar-width-thin);
		}
	}
</style>
