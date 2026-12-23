<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';

	let lastMessage: string | null = null;
	$effect(() => {
		const message = toastStore.message;
		if (message && message !== lastMessage) {
			announcePolite(message);
		}
		lastMessage = message;
	});
</script>

{#if toastStore.message}
	<div class="toast">{toastStore.message}</div>
{/if}

<style>
	.toast {
		position: fixed;
		inset-block-start: var(--md-sys-space-3-5);
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: var(--z-toast);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		color: var(--md-sys-color-inverse-on-surface);
		background: var(--md-sys-color-inverse-surface);
		border: 1px solid color-mix(in oklch, var(--md-sys-color-inverse-on-surface) 14%, transparent);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-4);
		border-radius: var(--md-sys-shape-corner-full);
		box-shadow: var(--md-sys-elevation-level3);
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
