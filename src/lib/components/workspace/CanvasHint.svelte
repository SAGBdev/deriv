<script lang="ts">
	import type { CanvasMode } from '#lib/canvas/types.ts';

	interface Props {
		mode: CanvasMode;
	}

	let { mode }: Props = $props();
</script>

<footer class="hint" data-mode={mode}>
	{#if mode === 'select'}
		Click a capture to select · Drag to move · <kbd>Ctrl+C</kbd> copy · <kbd>Ctrl+V</kbd> paste ·
		<kbd>Esc</kbd> deselect
	{:else if mode === 'write'}
		Draw with pen or mouse · Hold <kbd>Ctrl</kbd> to select · <kbd>Space</kbd> pan ·
		<kbd>S</kbd> select · <kbd>E</kbd> erase · <kbd>C</kbd> capture
	{:else if mode === 'erase'}
		Drag over strokes to erase · <kbd>Ctrl+Z</kbd> to undo · Press <kbd>W</kbd> to write
	{:else if mode === 'link'}
		Drag an arrow between captures to join them into a multiline group · <kbd>Del</kbd> removes a selected
		arrow
	{:else}
		Drag a box around your derivation to capture · Press <kbd>W</kbd> to return to Write mode
	{/if}
</footer>

<style>
	/* Floating bottom hint pill (shown on mobile and thin desktop sidebar) */
	.hint {
		position: absolute;
		bottom: 14px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 10;
		max-width: calc(100vw - 120px);
		font-size: var(--text-sm);
		line-height: var(--leading-tight);
		color: var(--color-fg-muted);
		background: color-mix(in oklab, var(--color-bg-subtle) 92%, transparent);
		padding: 6px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border-subtle);
		pointer-events: none;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.hint[data-mode='erase'] {
		background: color-mix(in oklab, var(--color-warning-subtle) 94%, transparent);
		border-color: color-mix(in oklab, var(--color-warning) 40%, transparent);
		color: var(--color-warning);
	}

	.hint[data-mode='capture'] {
		background: color-mix(in oklab, var(--color-info-subtle) 94%, transparent);
		border-color: color-mix(in oklab, var(--color-info) 40%, transparent);
		color: var(--color-info);
	}

	.hint[data-mode='link'] {
		background: color-mix(in oklch, var(--color-chain-subtle) 94%, transparent);
		border-color: color-mix(in oklch, var(--color-chain) 40%, transparent);
		color: var(--color-chain);
	}

	@media (min-width: 768px) {
		.hint {
			display: none;
		}
	}
</style>
