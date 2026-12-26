<script lang="ts">
	import type { FocusCandidate } from '#lib/a11y/focus.ts';
	import ModalDialog from './ModalDialog.svelte';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		confirmLabel: string;
		cancelLabel?: string;
		fallbackFocus?: FocusCandidate | readonly FocusCandidate[];
		onConfirm: () => void;
		onCancel: () => void;
	}

	let {
		open,
		title,
		description,
		confirmLabel,
		cancelLabel = 'Cancel',
		fallbackFocus,
		onConfirm,
		onCancel
	}: Props = $props();
</script>

<ModalDialog
	{open}
	onClose={onCancel}
	hasDescription={true}
	initialFocusSelector="[data-cancel-dialog]"
	{fallbackFocus}
	class="confirm-dialog"
>
	{#snippet children({ titleId, descriptionId })}
		<div class="confirm-dialog-body">
			<h2 id={titleId}>{title}</h2>
			<p id={descriptionId}>{description}</p>
			<div class="confirm-dialog-actions">
				<button
					type="button"
					class="ui-btn confirm-cancel-btn"
					data-cancel-dialog
					onclick={onCancel}
				>
					{cancelLabel} <kbd>Esc</kbd>
				</button>
				<button
					type="button"
					class="ui-btn confirm-danger-btn"
					data-confirm-clear
					onclick={onConfirm}
				>
					{confirmLabel}
				</button>
			</div>
		</div>
	{/snippet}
</ModalDialog>

<style>
	:global(dialog.confirm-dialog) {
		inline-size: min(23.75rem, calc(100vw - var(--md-sys-space-4) * 2));
	}

	.confirm-dialog-body {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-6);
	}

	.confirm-dialog-body h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: var(--leading-tight);
		text-wrap: balance;
	}

	.confirm-dialog-body p {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--md-sys-color-on-surface-variant);
		line-height: var(--leading-normal);
		text-wrap: pretty;
	}

	.confirm-dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--md-sys-space-2);
		margin-block-start: var(--md-sys-space-1-5);
	}

	.confirm-cancel-btn,
	.confirm-danger-btn {
		gap: var(--md-sys-space-1-5);
		block-size: 2.5rem;
		padding-inline: var(--md-sys-space-4);
		line-height: 1;
	}

	.confirm-cancel-btn {
		background: var(--md-sys-color-surface-container-high);
	}

	.confirm-cancel-btn:hover {
		background: var(--md-sys-color-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.confirm-danger-btn {
		border-color: transparent;
		background: var(--md-sys-color-error);
		color: var(--md-sys-color-on-primary);
	}

	.confirm-danger-btn:hover {
		background: color-mix(in oklch, var(--md-sys-color-error) 88%, var(--md-sys-color-on-surface));
		border-color: transparent;
	}

	.confirm-dialog-actions kbd {
		opacity: 0.78;
	}
</style>
