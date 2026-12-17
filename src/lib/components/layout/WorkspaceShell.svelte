<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		sidebarThin: boolean;
		theme: 'light' | 'dark';
		rail: Snippet;
		stage: Snippet;
		inspector?: Snippet;
		overlays?: Snippet;
	}

	let { sidebarThin, theme, rail, stage, inspector, overlays }: Props = $props();
</script>

<div class={['workspace', { 'sidebar-thin': sidebarThin }]} data-theme={theme}>
	{@render rail()}
	{@render stage()}
	{@render inspector?.()}
	{@render overlays?.()}
</div>

<style>
	:global(html, body) {
		margin: 0;
		padding: 0;
		inline-size: 100%;
		block-size: 100%;
		overflow: hidden;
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
