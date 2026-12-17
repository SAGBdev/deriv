<script lang="ts">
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

	function attachDialog(dialog: HTMLDialogElement) {
		if (!dialog.open) {
			dialog.showModal();
		}
		const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-confirm-clear]');
		confirmBtn?.focus();
		return () => {
			if (dialog.open) {
				dialog.close();
			}
		};
	}
</script>

{#if open}
	<dialog
		class="confirm-dialog"
		aria-labelledby="clear-dialog-title"
		aria-describedby="clear-dialog-desc"
		{@attach attachDialog}
		oncancel={(e) => {
			e.preventDefault();
			onCancel();
		}}
		onclick={(e) => {
			if (e.target === e.currentTarget) {
				onCancel();
			}
		}}
	>
		<div class="confirm-dialog-body">
			<h2 id="clear-dialog-title">{title}</h2>
			<p id="clear-dialog-desc">{description}</p>
			<div class="confirm-dialog-actions">
				<button type="button" class="confirm-cancel-btn" onclick={onCancel}>
					{cancelLabel} <kbd>Esc</kbd>
				</button>
				<button type="button" class="confirm-danger-btn" data-confirm-clear onclick={onConfirm}>
					{confirmLabel} <kbd>Enter</kbd>
				</button>
			</div>
		</div>
	</dialog>
{/if}

<style>
	.confirm-dialog {
		margin: auto;
		padding: 0;
		inline-size: min(23.75rem, calc(100vw - var(--space-4) * 2));
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		box-shadow: var(--shadow-popover);
	}

	.confirm-dialog::backdrop {
		background: var(--color-backdrop);
		backdrop-filter: blur(4px);
	}

	.confirm-dialog-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-2-5);
		padding: var(--space-4);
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
		block-size: 2.125rem;
		padding-block: 0;
		padding-inline: var(--space-3);
		border-radius: var(--radius-md);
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
		outline: none;
		box-shadow:
			0 0 0 2px var(--color-bg-subtle),
			0 0 0 4px var(--color-focus);
	}

	.confirm-cancel-btn {
		border: 1px solid var(--color-border);
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.confirm-cancel-btn:hover {
		background: var(--color-bg);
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
