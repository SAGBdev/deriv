<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import type { CanvasMode } from '#lib/canvas/types.ts';
	import Tooltip from '#lib/components/ui/Tooltip.svelte';

	interface Props {
		mode: CanvasMode;
	}

	const STORAGE_KEY = 'deriv:mode-guide-collapsed:v1';

	function loadCollapsed(): boolean {
		if (typeof localStorage === 'undefined') return false;
		try {
			return localStorage.getItem(STORAGE_KEY) === '1';
		} catch {
			return false;
		}
	}

	let { mode }: Props = $props();
	let collapsed = $state(loadCollapsed());

	function toggleCollapsed() {
		collapsed = !collapsed;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0');
		} catch {
			// Ignore storage quota errors
		}
	}

	const MODE_LABELS: Record<CanvasMode, string> = {
		select: 'Select',
		write: 'Write',
		erase: 'Erase',
		capture: 'Capture',
		link: 'Link'
	};

	let previousMode: CanvasMode | null = null;
	$effect(() => {
		const currentMode = mode;
		if (previousMode !== null && previousMode !== currentMode) {
			announcePolite(`${MODE_LABELS[currentMode]} mode`);
		}
		previousMode = currentMode;
	});
</script>

<div class={['mode-guide', { collapsed }]} data-mode={mode}>
	<span class="guide-title">{MODE_LABELS[mode]}</span>

	{#if !collapsed}
		<div class="guide-items">
			{#if mode === 'select'}
				<span>Click to select · Drag to move</span>
				<span><kbd>Ctrl+C</kbd>/<kbd>V</kbd> copy/paste</span>
				<span><kbd>Esc</kbd> deselect · <kbd>W</kbd> write</span>
			{:else if mode === 'write'}
				<span>Draw with pen or mouse</span>
				<span><kbd>Space</kbd>+drag pan</span>
				<span>Scroll zoom · <kbd>F</kbd> center · <kbd>0</kbd> reset</span>
			{:else if mode === 'erase'}
				<span>Drag over strokes to erase</span>
				<span><kbd>Ctrl+Z</kbd> undo</span>
				<span><kbd>W</kbd> write</span>
			{:else if mode === 'link'}
				<span>Drag between captures to join</span>
				<span>Click arrow + <kbd>Del</kbd> unlink</span>
				<span><kbd>W</kbd> write</span>
			{:else}
				<span>Drag a box around math for OCR</span>
				<span><kbd>Esc</kbd> cancel</span>
				<span><kbd>W</kbd> write</span>
			{/if}
		</div>
	{/if}

	<Tooltip text={collapsed ? 'Show shortcuts' : 'Hide shortcuts'} placement="top">
		{#snippet trigger(tooltipProps)}
			<button
				type="button"
				class="guide-toggle"
				onclick={toggleCollapsed}
				aria-label={collapsed ? 'Keys: show mode shortcuts' : 'Hide mode shortcuts'}
				{...tooltipProps}
			>
				{collapsed ? 'Keys' : 'Hide'}
			</button>
		{/snippet}
	</Tooltip>
</div>

<style>
	/* Slim bottom status bar inside the canvas stage (never blocks the top-left corner) */
	.mode-guide {
		display: none;
		position: absolute;
		inset-block-end: var(--space-2-5);
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: 15;
		max-inline-size: calc(100% - var(--space-4));
		align-items: center;
		gap: var(--space-2-5);
		padding-block: var(--space-1);
		padding-inline: var(--space-2-5);
		border-radius: var(--radius-pill);
		border: 1px solid var(--color-border-subtle);
		background: color-mix(in oklch, var(--color-bg-subtle) 92%, transparent);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		line-height: var(--leading-tight);
		box-shadow: var(--shadow-popover);
		backdrop-filter: blur(8px);
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.mode-guide.collapsed {
		gap: var(--space-1-5);
		padding-inline: var(--space-2);
	}

	.mode-guide[data-mode='erase'] {
		background: color-mix(in oklch, var(--color-warning-subtle) 94%, transparent);
		border-color: color-mix(in oklch, var(--color-warning) 35%, transparent);
	}

	.mode-guide[data-mode='capture'] {
		background: color-mix(in oklch, var(--color-info-subtle) 94%, transparent);
		border-color: color-mix(in oklch, var(--color-info) 35%, transparent);
	}

	.mode-guide[data-mode='link'] {
		background: color-mix(in oklch, var(--color-chain-subtle) 94%, transparent);
		border-color: color-mix(in oklch, var(--color-chain) 38%, transparent);
	}

	.guide-title {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--color-fg);
		flex-shrink: 0;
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

	.guide-items {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2-5);
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.guide-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-subtle);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		padding-block: var(--space-0-5);
		padding-inline: var(--space-1-5);
		border-radius: var(--radius-xs);
		cursor: pointer;
		flex-shrink: 0;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.guide-toggle:hover {
		background: var(--color-accent-subtle);
		color: var(--color-fg);
	}

	.guide-toggle:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 1px;
	}

	@media (min-width: 48rem) {
		.mode-guide {
			display: inline-flex;
		}
	}
</style>
