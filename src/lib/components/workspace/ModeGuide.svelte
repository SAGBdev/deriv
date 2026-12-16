<script lang="ts">
	import type { CanvasMode } from '#lib/canvas/types.ts';

	interface Props {
		mode: CanvasMode;
	}

	let { mode }: Props = $props();
</script>

<div class="mode-guide" data-mode={mode} aria-live="polite">
	{#if mode === 'select'}
		<div class="guide-title">Select</div>
		<ul class="guide-list">
			<li>Click a capture to select · Drag to move</li>
			<li><kbd>Ctrl+C</kbd> copy · <kbd>Ctrl+V</kbd> paste</li>
			<li><kbd>Esc</kbd> deselect · <kbd>W</kbd> write</li>
		</ul>
	{:else if mode === 'write'}
		<div class="guide-title">Write</div>
		<ul class="guide-list">
			<li>Draw with pen or mouse</li>
			<li>Hold <kbd>Space</kbd> + drag to pan</li>
			<li>Scroll to zoom · <kbd>F</kbd> center · <kbd>0</kbd> reset</li>
		</ul>
	{:else if mode === 'erase'}
		<div class="guide-title">Erase</div>
		<ul class="guide-list">
			<li>Drag over strokes to erase</li>
			<li><kbd>Ctrl+Z</kbd> to undo</li>
			<li>Press <kbd>W</kbd> to write again</li>
		</ul>
	{:else if mode === 'link'}
		<div class="guide-title">Link</div>
		<ul class="guide-list">
			<li>Drag from one capture to another to join</li>
			<li>Click an arrow + <kbd>Del</kbd> to unlink</li>
			<li>Press <kbd>W</kbd> to write again</li>
		</ul>
	{:else}
		<div class="guide-title">Capture</div>
		<ul class="guide-list">
			<li>Drag a box around math for OCR</li>
			<li>Press <kbd>Esc</kbd> to cancel</li>
			<li>Press <kbd>W</kbd> to write again</li>
		</ul>
	{/if}
</div>

<style>
	/* Floating top-left mode guide on the canvas (always visible, near the sidebar) */
	.mode-guide {
		position: absolute;
		top: 14px;
		left: 14px;
		z-index: 15;
		pointer-events: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-width: min(260px, calc(100% - 28px));
		padding: 10px 12px;
		border-radius: var(--radius-sheet-sm);
		border: 1px solid var(--color-border-subtle);
		background: color-mix(in oklab, var(--color-bg-muted) 92%, transparent);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		line-height: 1.45;
		box-shadow: var(--shadow-sm);
		backdrop-filter: blur(8px);
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.mode-guide[data-mode='erase'] {
		background: var(--color-warning-subtle);
		border-color: color-mix(in oklab, var(--color-warning) 35%, transparent);
	}

	.mode-guide[data-mode='capture'] {
		background: var(--color-info-subtle);
		border-color: color-mix(in oklab, var(--color-info) 35%, transparent);
	}

	.mode-guide[data-mode='link'] {
		background: var(--color-chain-subtle);
		border-color: color-mix(in oklch, var(--color-chain) 38%, transparent);
	}

	.guide-title {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--color-fg);
	}

	.mode-guide[data-mode='erase'] .guide-title {
		color: var(--color-warning);
	}

	.mode-guide[data-mode='capture'] .guide-title {
		color: var(--color-info);
	}

	.mode-guide[data-mode='link'] .guide-title {
		color: var(--color-chain);
	}

	.guide-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	@media (min-width: 768px) {
		.mode-guide {
			border-radius: var(--radius-sheet);
		}
	}
</style>
