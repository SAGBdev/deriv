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
	<a class="ui-skip-link" href="#workspace-main">Skip to main canvas</a>
	<h1 class="sr-only">{title}</h1>
	{@render rail()}
	{@render stage()}
	{@render inspector?.()}
	{@render overlays?.()}
</div>

<style>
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
