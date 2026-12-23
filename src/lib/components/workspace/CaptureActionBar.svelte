<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { CaptureBarActions } from './contracts.ts';

	interface Props {
		mode: 'tab' | 'docked' | 'modal';
		isRecognizing: boolean;
		canCopy: boolean;
		copied?: boolean;
		isOpen?: boolean;
		isZoomed?: boolean;
		hasError?: boolean;
		actions: CaptureBarActions;
	}

	let {
		mode,
		isRecognizing,
		canCopy,
		copied = false,
		isOpen = false,
		isZoomed = false,
		hasError = false,
		actions
	}: Props = $props();

	const zoomAriaLabel = $derived(
		mode === 'modal'
			? 'Exit zoomed view'
			: mode === 'docked'
				? 'Expand capture view'
				: isZoomed
					? 'Exit zoomed view'
					: 'Zoom formula to modal'
	);

	const zoomTitle = $derived(
		mode === 'modal'
			? 'Exit zoomed view'
			: mode === 'docked'
				? 'Expand capture view'
				: isZoomed
					? 'Exit zoomed view'
					: 'Zoom to modal'
	);
</script>

<button
	type="button"
	class="tab-btn"
	onclick={actions.onRerun}
	disabled={isRecognizing}
	aria-label="Re-run OCR"
	title="Re-run OCR"
>
	<Icon name="refresh-cw" size={14} class={isRecognizing ? 'blob-spin' : ''} />
</button>
<button
	type="button"
	class={['tab-btn', 'copy-capture-btn', { copied }]}
	onclick={actions.onCopy}
	disabled={isRecognizing || !canCopy}
	aria-label={copied ? 'Copied for LLM' : 'Copy for LLM'}
	title={copied ? 'Copied!' : 'Copy for LLM'}
>
	<Icon name={copied ? 'check' : 'copy'} size={14} />
</button>
<button
	type="button"
	class="tab-btn"
	onclick={actions.onToggleZoom}
	aria-label={zoomAriaLabel}
	title={zoomTitle}
>
	<Icon name={mode === 'modal' ? 'minimize-2' : 'maximize-2'} size={14} />
</button>
<button
	type="button"
	class="tab-btn delete-capture-btn"
	onclick={actions.onDelete}
	aria-label="Delete capture"
	title="Delete capture"
>
	<Icon name="trash" size={14} />
</button>
{#if mode === 'tab'}
	<button
		type="button"
		class={['tab-btn', 'toggle-capture-btn', { open: isOpen }]}
		onclick={actions.onClose}
		aria-label={isOpen ? 'Close captured formula' : 'Open captured formula'}
		aria-expanded={isOpen}
		title={isOpen ? 'Collapse' : 'Open captured formula'}
	>
		{#if isOpen}
			<Icon name="x" size={14} />
		{:else if hasError}
			<Icon name="alert-circle" size={14} />
		{:else}
			<Icon name="sigma" size={14} />
		{/if}
	</button>
{:else}
	<button type="button" class="tab-btn" onclick={actions.onClose} aria-label="Close" title="Close">
		<Icon name="x" size={14} />
	</button>
{/if}

<style>
	.tab-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 32px;
		block-size: 28px;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		cursor: pointer;
	}

	.tab-btn:focus-visible {
		position: relative;
		z-index: 1;
	}

	.tab-btn:hover:not(:disabled) {
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
	}

	.tab-btn:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	.copy-capture-btn.copied {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
	}

	.delete-capture-btn:hover:not(:disabled) {
		color: var(--md-sys-color-error);
		background: var(--md-sys-color-error-container);
	}

	.toggle-capture-btn {
		color: var(--md-sys-color-primary);
	}
</style>
