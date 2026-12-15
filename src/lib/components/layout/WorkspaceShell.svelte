<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		sidebarThin: boolean;
		theme: 'light' | 'dark';
		rail: Snippet;
		stage: Snippet;
		overlays?: Snippet;
	}

	let { sidebarThin, theme, rail, stage, overlays }: Props = $props();
</script>

<div class={['workspace', { 'sidebar-thin': sidebarThin }]} data-theme={theme}>
	{@render rail()}
	{@render stage()}
	{@render overlays?.()}
</div>

<style>
	:global(html, body) {
		margin: 0;
		padding: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}

	.workspace {
		position: relative;
		width: 100vw;
		height: 100dvh;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		user-select: none;
		color: var(--color-fg);
		background: var(--color-shell);
	}

	@media (min-width: 768px) {
		.workspace {
			--sidebar-width: 224px;
			flex-direction: row;
		}

		.workspace.sidebar-thin {
			--sidebar-width: 68px;
		}
	}
</style>
