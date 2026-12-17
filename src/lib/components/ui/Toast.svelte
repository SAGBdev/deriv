<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';

	interface Props {
		message: string | null;
	}

	let { message }: Props = $props();

	let lastMessage: string | null = null;
	$effect(() => {
		if (message && message !== lastMessage) {
			announcePolite(message);
		}
		lastMessage = message;
	});
</script>

{#if message}
	<div class="toast">{message}</div>
{/if}

<style>
	.toast {
		position: fixed;
		inset-block-start: var(--space-3-5);
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: 60;
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		color: var(--color-accent-fg);
		background: var(--color-accent);
		border: 1px solid color-mix(in oklch, var(--color-accent-fg) 14%, transparent);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-3-5);
		border-radius: var(--radius-pill);
		box-shadow: var(--shadow-popover);
		animation: toast-in var(--motion) ease-out;
	}

	@keyframes toast-in {
		from {
			opacity: 0;
			transform: translate(-50%, -6px);
		}
		to {
			opacity: 1;
			transform: translate(-50%, 0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.toast {
			animation: none;
		}
	}
</style>
