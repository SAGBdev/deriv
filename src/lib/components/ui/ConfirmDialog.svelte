<script lang="ts">
	import ModalDialog from './ModalDialog.svelte';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		confirmLabel: string;
		cancelLabel?: string;
		onConfirm: () => void;
		onCancel: () => void;
	}

	let {
		open,
		title,
		description,
		confirmLabel,
		cancelLabel = 'Cancel',
		onConfirm,
		onCancel
	}: Props = $props();
</script>

<ModalDialog
	{open}
	onClose={onCancel}
	hasDescription={true}
	initialFocusSelector="[data-cancel-dialog]"
	class="confirm-dialog"
>
	{#snippet children({ titleId, descriptionId })}
		<div class="confirm-dialog-body">
			<h2 id={titleId}>{title}</h2>
			<p id={descriptionId}>{description}</p>
			<div class="confirm-dialog-actions">
				<button type="button" class="confirm-cancel-btn" data-cancel-dialog onclick={onCancel}>
					{cancelLabel} <kbd>Esc</kbd>
				</button>
				<button type="button" class="confirm-danger-btn" data-confirm-clear onclick={onConfirm}>
					{confirmLabel}
				</button>
			</div>
		</div>
	{/snippet}
</ModalDialog>

<style>
	:global(dialog.confirm-dialog) {
		inline-size: min(23.75rem, calc(100vw - var(--space-4) * 2));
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
		color: var(--color-fg-muted);
		line-height: var(--leading-normal);
		text-wrap: pretty;
	}

	.confirm-dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-block-start: var(--space-1-5);
	}

	.confirm-cancel-btn,
	.confirm-danger-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1-5);
		block-size: 2.5rem;
		padding-block: 0;
		padding-inline: var(--md-sys-space-4);
		border-radius: var(--md-sys-shape-corner-full);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: 1;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.confirm-cancel-btn:focus-visible,
	.confirm-danger-btn:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
		box-shadow: 0 0 0 2px var(--color-bg-subtle);
	}

	.confirm-cancel-btn {
		border: 1px solid var(--color-border-control);
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.confirm-cancel-btn:hover {
		background: var(--color-bg);
		border-color: var(--color-border-control-strong);
	}

	.confirm-danger-btn {
		border: 1px solid transparent;
		background: var(--color-danger);
		color: var(--color-accent-fg);
	}

	.confirm-danger-btn:hover {
		background: color-mix(in oklch, var(--color-danger) 88%, var(--color-fg));
	}

	.confirm-dialog-actions kbd {
		opacity: 0.78;
	}
</style>
