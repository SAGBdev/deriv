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
		width: min(380px, calc(100vw - 32px));
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		box-shadow: var(--shadow-popover);
	}

	.confirm-dialog::backdrop {
		background: light-dark(
			color-mix(in oklab, var(--stone-900) 28%, transparent),
			color-mix(in oklab, var(--obsidian-975) 64%, transparent)
		);
	}

	.confirm-dialog-body {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 18px;
	}

	.confirm-dialog-body h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: 1.3;
	}

	.confirm-dialog-body p {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		line-height: 1.45;
		text-wrap: pretty;
	}

	.confirm-dialog-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 6px;
	}

	.confirm-cancel-btn,
	.confirm-danger-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 34px;
		padding: 0 12px;
		border-radius: var(--radius-md);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: 1;
		cursor: pointer;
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
		filter: brightness(1.06);
	}

	.confirm-dialog-actions kbd {
		opacity: 0.78;
	}
</style>
