<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { isFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import type { WorkspaceMode } from '#lib/workspace/types.ts';
	import Tooltip from '#lib/components/ui/Tooltip.svelte';

	interface Props {
		mode: WorkspaceMode;
		hasSelectedImage?: boolean;
		hasDraftCapture?: boolean;
		onCaptureAction?: () => void;
		onCommitDraft?: () => void;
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

	let {
		mode,
		hasSelectedImage = false,
		hasDraftCapture = false,
		onCaptureAction,
		onCommitDraft
	}: Props = $props();
	let collapsed = $state(loadCollapsed());
	let guideEl = $state<HTMLDivElement | null>(null);

	const showGuide = $derived(mode === 'capture' || mode === 'link');

	function handleCaptureAction() {
		onCaptureAction?.();
		void restoreFocusAfterTick([
			() => guideEl?.querySelector<HTMLElement>('.guide-action'),
			'.draft-panel .inline-primary-btn',
			'canvas',
			'#workspace-main'
		]);
	}

	function handleCommitDraft() {
		onCommitDraft?.();
		void restoreFocusAfterTick([
			() =>
				document.activeElement instanceof HTMLElement &&
				document.activeElement !== document.body &&
				isFocusableElement(document.activeElement)
					? document.activeElement
					: null,
			'.capture-tab.selected .toggle-capture-btn',
			() => guideEl?.querySelector<HTMLElement>('.guide-action'),
			'canvas',
			'#workspace-main'
		]);
	}

	function toggleCollapsed() {
		collapsed = !collapsed;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0');
		} catch {
			// Ignore storage quota errors
		}
	}

	const MODE_LABELS: Record<WorkspaceMode, string> = {
		select: 'Select',
		write: 'Write',
		erase: 'Erase',
		capture: 'Capture',
		link: 'Link'
	};

	let previousMode: WorkspaceMode | null = null;
	$effect(() => {
		const currentMode = mode;
		if (previousMode !== null && previousMode !== currentMode) {
			announcePolite(`${MODE_LABELS[currentMode]} mode`);
		}
		previousMode = currentMode;
	});
</script>

{#if showGuide}
	<div bind:this={guideEl} class={['mode-guide', { collapsed }]} data-mode={mode}>
		<span class="guide-title">{MODE_LABELS[mode]}</span>

		{#if !collapsed}
			<div class="guide-items">
				{#if mode === 'link'}
					<span>Drag between captures to join</span>
					<span>Click arrow + <kbd>Del</kbd> unlink</span>
					<span><kbd>W</kbd> write</span>
				{:else}
					<span>Drag a box or press <kbd>Enter</kbd> to capture</span>
					<span><kbd>+</kbd>/<kbd>-</kbd> zoom</span>
					<span><kbd>Esc</kbd> cancel</span>
					<span><kbd>W</kbd> write</span>
				{/if}
			</div>
		{/if}

		{#if mode === 'capture' && onCaptureAction}
			{#if hasDraftCapture && onCommitDraft}
				<button type="button" class="guide-action" onclick={handleCommitDraft}> Run OCR </button>
			{:else}
				<button type="button" class="guide-action" onclick={handleCaptureAction}>
					{hasSelectedImage ? 'Capture selected' : 'Capture region'}
				</button>
			{/if}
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
{/if}

<style>
	/* Slim bottom status bar inside the canvas stage (never blocks the top-left corner) */
	.mode-guide {
		display: none;
		position: absolute;
		inset-block-end: var(--md-sys-space-2-5);
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: 15;
		max-inline-size: calc(100% - var(--md-sys-space-4));
		align-items: center;
		gap: var(--md-sys-space-3);
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-3);
		border-radius: var(--md-sys-shape-corner-full);
		border: 1px solid var(--md-sys-color-outline-variant);
		background: color-mix(in oklch, var(--md-sys-color-surface-container) 92%, transparent);
		color: var(--md-sys-color-on-surface-variant);
		font-size: var(--text-xs);
		line-height: var(--leading-tight);
		box-shadow: var(--md-sys-elevation-level2);
		backdrop-filter: blur(8px);
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.mode-guide.collapsed {
		gap: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2);
	}

	.mode-guide[data-mode='capture'] {
		background: var(--md-sys-color-secondary-container);
		color: var(--md-sys-color-on-secondary-container);
		border-color: color-mix(in oklch, var(--md-sys-color-secondary) 35%, transparent);
	}

	.mode-guide[data-mode='link'] {
		background: var(--md-sys-color-tertiary-container);
		color: var(--md-sys-color-on-tertiary-container);
		border-color: color-mix(in oklch, var(--md-sys-color-tertiary) 38%, transparent);
	}

	.guide-title {
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--md-sys-color-on-surface);
		flex-shrink: 0;
	}

	.mode-guide[data-mode='capture'] .guide-title {
		color: var(--md-sys-color-secondary);
	}

	.mode-guide[data-mode='link'] .guide-title {
		color: var(--md-sys-color-tertiary);
	}

	.guide-items {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-2-5);
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.guide-action {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 1px solid var(--md-sys-color-secondary);
		background: var(--md-sys-color-secondary);
		color: var(--md-sys-color-on-secondary);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: var(--leading-tight);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-full);
		cursor: pointer;
		flex-shrink: 0;
		transition:
			opacity var(--motion) ease,
			background-color var(--motion) ease;
	}

	.guide-action:hover {
		opacity: 0.9;
	}

	.guide-action:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
	}

	.guide-toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--md-sys-color-on-surface-subtle);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-1-5);
		border-radius: var(--md-sys-shape-corner-extra-small);
		cursor: pointer;
		flex-shrink: 0;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.guide-toggle:hover {
		background: var(--md-sys-color-primary-container);
		color: var(--md-sys-color-on-surface);
	}

	.guide-toggle:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
	}

	@media (min-width: 48rem) {
		.mode-guide {
			display: inline-flex;
		}
	}
</style>
