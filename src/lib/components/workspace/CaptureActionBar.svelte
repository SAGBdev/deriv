<script lang="ts">
	import { useFocusRegistry } from '#lib/a11y/focus-registry.ts';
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
		captureIndex?: number;
		captureId?: string;
		isSelected?: boolean;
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
		captureIndex,
		captureId,
		isSelected = false,
		actions
	}: Props = $props();

	const focusRegistry = useFocusRegistry();

	const rerunAriaLabel = $derived(
		captureIndex !== undefined ? `Re-run OCR for capture ${captureIndex}` : 'Re-run OCR'
	);

	const copyAriaLabel = $derived(
		copied
			? captureIndex !== undefined
				? `Copied capture ${captureIndex} for LLM`
				: 'Copied for LLM'
			: captureIndex !== undefined
				? `Copy capture ${captureIndex} for LLM`
				: 'Copy for LLM'
	);

	const zoomAriaLabel = $derived(
		mode === 'modal'
			? captureIndex !== undefined
				? `Exit zoomed view for capture ${captureIndex}`
				: 'Exit zoomed view'
			: mode === 'docked'
				? captureIndex !== undefined
					? `Expand capture ${captureIndex} view`
					: 'Expand capture view'
				: isZoomed
					? captureIndex !== undefined
						? `Exit zoomed view for capture ${captureIndex}`
						: 'Exit zoomed view'
					: captureIndex !== undefined
						? `Zoom capture ${captureIndex} formula to modal`
						: 'Zoom formula to modal'
	);

	const deleteAriaLabel = $derived(
		captureIndex !== undefined ? `Delete capture ${captureIndex}` : 'Delete capture'
	);

	const toggleAriaLabel = $derived(
		isOpen
			? captureIndex !== undefined
				? `Close capture ${captureIndex} formula`
				: 'Close captured formula'
			: captureIndex !== undefined
				? `Open capture ${captureIndex} formula`
				: 'Open captured formula'
	);

	const closeAriaLabel = $derived(
		captureIndex !== undefined ? `Close capture ${captureIndex}` : 'Close'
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
	class="ui-btn-icon tab-btn"
	onclick={actions.onRerun}
	disabled={isRecognizing}
	aria-label={rerunAriaLabel}
	title="Re-run OCR"
>
	<Icon name="refresh-cw" size={14} class={isRecognizing ? 'ui-spin' : ''} />
</button>
<button
	type="button"
	class={['ui-btn-icon', 'tab-btn', 'copy-capture-btn', { copied }]}
	onclick={actions.onCopy}
	disabled={isRecognizing || !canCopy}
	aria-label={copyAriaLabel}
	title={copied ? 'Copied!' : 'Copy for LLM'}
>
	<Icon name={copied ? 'check' : 'copy'} size={14} />
</button>
<button
	type="button"
	class="ui-btn-icon tab-btn"
	onclick={actions.onToggleZoom}
	aria-label={zoomAriaLabel}
	title={zoomTitle}
>
	<Icon name={mode === 'modal' || isZoomed ? 'minimize-2' : 'maximize-2'} size={14} />
</button>
<button
	type="button"
	class="ui-btn-icon ui-btn-danger tab-btn delete-capture-btn"
	onclick={actions.onDelete}
	aria-label={deleteAriaLabel}
	title="Delete capture"
>
	<Icon name="trash" size={14} />
</button>
{#if mode === 'tab'}
	<button
		type="button"
		class={['ui-btn-icon', 'tab-btn', 'toggle-capture-btn', { open: isOpen }]}
		{@attach captureId !== undefined
			? focusRegistry?.attach(
					isSelected ? ['capture-toggle', 'capture-toggle-selected'] : 'capture-toggle',
					captureId
				)
			: undefined}
		onclick={actions.onClose}
		aria-label={toggleAriaLabel}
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
	<button
		type="button"
		class="ui-btn-icon tab-btn"
		onclick={actions.onClose}
		aria-label={closeAriaLabel}
		title="Close"
	>
		<Icon name="x" size={14} />
	</button>
{/if}

<style>
	.copy-capture-btn.copied {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
	}

	.toggle-capture-btn {
		color: var(--md-sys-color-primary);
	}
</style>
