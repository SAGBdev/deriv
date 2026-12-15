<script lang="ts">
	interface Props {
		message: string | null;
	}

	let { message }: Props = $props();
</script>

{#if message}
	<div class="toast" role="status">{message}</div>
{/if}

<style>
	.toast {
		position: fixed;
		top: 14px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 30;
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--color-accent-fg);
		background: var(--color-accent);
		padding: 7px 14px;
		border-radius: var(--radius-pill);
		box-shadow: var(--shadow-popover);
	}
</style>
