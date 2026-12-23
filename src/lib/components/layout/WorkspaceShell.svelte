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
		inset-block-start: var(--md-sys-space-3);
		inset-inline-start: var(--md-sys-space-3);
		z-index: 100;
		padding-inline: var(--md-sys-space-3);
		padding-block: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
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
		color: var(--md-sys-color-on-surface);
		background: var(--md-sys-color-surface-dim);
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
