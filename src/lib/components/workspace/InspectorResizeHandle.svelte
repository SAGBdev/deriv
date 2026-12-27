<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { MAX_INSPECTOR_WIDTH, MIN_INSPECTOR_WIDTH } from '#lib/workspace/preferences.svelte.ts';

	interface Props {
		width: number;
		mode?: 'handle' | 'buttons';
		minWidth?: number;
		maxWidth?: number;
		stepWidth?: number;
		resizing?: boolean;
		onResize: (nextWidth: number) => void;
	}

	const DEFAULT_STEP_WIDTH = 40;

	let {
		width,
		mode = 'handle',
		minWidth = MIN_INSPECTOR_WIDTH,
		maxWidth = MAX_INSPECTOR_WIDTH,
		stepWidth = DEFAULT_STEP_WIDTH,
		resizing = $bindable(false),
		onResize
	}: Props = $props();

	let dragStartX = 0;
	let dragStartWidth = 0;

	const canWiden = $derived(width < maxWidth);
	const canNarrow = $derived(width > minWidth);

	function clampWidth(value: number): number {
		return Math.min(maxWidth, Math.max(minWidth, Math.round(value)));
	}

	function stepResize(delta: number): void {
		const next = clampWidth(width + delta);
		if (next !== width) {
			onResize(next);
		}
	}

	function startResize(e: PointerEvent) {
		if (e.button !== 0) return;
		resizing = true;
		dragStartX = e.clientX;
		dragStartWidth = width;
		const target = e.currentTarget as HTMLElement;
		try {
			target.setPointerCapture(e.pointerId);
		} catch {
			// Ignore synthetic pointer events without active capture
		}
	}

	function moveResize(e: PointerEvent) {
		if (!resizing) return;
		const delta = dragStartX - e.clientX;
		onResize(clampWidth(dragStartWidth + delta));
	}

	function endResize(e: PointerEvent) {
		if (!resizing) return;
		resizing = false;
		const target = e.currentTarget as HTMLElement;
		try {
			target.releasePointerCapture(e.pointerId);
		} catch {
			// Ignore synthetic pointer events without active capture
		}
	}

	function handleResizeKeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowLeft') {
			e.preventDefault();
			onResize(clampWidth(width + 16));
		} else if (e.key === 'ArrowRight') {
			e.preventDefault();
			onResize(clampWidth(width - 16));
		}
	}
</script>

{#if mode === 'buttons'}
	<button
		type="button"
		class="ui-btn-icon ui-btn-icon-sm inspector-resize-btn"
		onclick={() => canWiden && stepResize(stepWidth)}
		aria-label="Widen inspector"
		aria-disabled={!canWiden}
		title="Widen inspector"
	>
		<Icon name="arrow-left" size={14} />
	</button>
	<button
		type="button"
		class="ui-btn-icon ui-btn-icon-sm inspector-resize-btn"
		onclick={() => canNarrow && stepResize(-stepWidth)}
		aria-label="Narrow inspector"
		aria-disabled={!canNarrow}
		title="Narrow inspector"
	>
		<Icon name="arrow-right" size={14} />
	</button>
{:else}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class={['resize-handle', { resizing }]}
		role="separator"
		aria-orientation="vertical"
		aria-label="Resize inspector panel"
		aria-valuenow={width}
		aria-valuemin={minWidth}
		aria-valuemax={maxWidth}
		tabindex="0"
		onpointerdown={startResize}
		onpointermove={moveResize}
		onpointerup={endResize}
		onpointercancel={endResize}
		onkeydown={handleResizeKeydown}
	></div>
{/if}

<style>
	.resize-handle {
		display: none;
	}

	.inspector-resize-btn {
		display: none;
		border: 0;
	}

	.inspector-resize-btn:hover:not([aria-disabled='true']) {
		background: var(--md-sys-color-primary-container);
	}

	@media (min-width: 48rem) {
		.resize-handle {
			display: block;
			position: absolute;
			inset-block: 14px;
			inset-inline-start: -12px;
			inline-size: 24px;
			cursor: col-resize;
			touch-action: none;
			z-index: var(--z-chrome);
			border-radius: var(--md-sys-shape-corner-full);
			background: transparent;
			transition: background-color var(--motion) ease;
		}

		.resize-handle::before {
			content: '';
			position: absolute;
			inset-block: 0;
			inset-inline-start: 50%;
			transform: translateX(-50%);
			inline-size: 3px;
			border-radius: var(--md-sys-shape-corner-full);
			background: transparent;
			transition: background-color var(--motion) ease;
		}

		.resize-handle:hover::before {
			background: var(--md-sys-color-outline);
		}

		.resize-handle:focus-visible::before,
		.resize-handle.resizing::before {
			background: var(--md-sys-color-primary);
		}

		.resize-handle:focus-visible {
			outline: 2px solid var(--md-sys-color-primary);
			outline-offset: -2px;
			box-shadow: 0 0 0 2px var(--md-sys-color-surface);
		}

		.inspector-resize-btn {
			display: inline-flex;
		}
	}
</style>
