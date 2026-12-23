<script lang="ts">
	import { announceAssertive, announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { toastStore } from '#lib/ui/toast.svelte.ts';

	let lastAnnouncedId = 0;

	$effect(() => {
		const message = toastStore.message;
		const id = toastStore.id;
		const tone = toastStore.tone;
		if (message && id !== lastAnnouncedId) {
			if (tone === 'error') {
				announceAssertive(message);
			} else {
				announcePolite(message);
			}
			lastAnnouncedId = id;
		}
	});

	$effect(() => {
		if (!toastStore.message) return;

		const handleKeyDown = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || e.defaultPrevented) return;
			if (document.querySelector('dialog[open]')) return;
			toastStore.dismiss();
		};

		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
		};
	});

	function attachToast(node: HTMLDivElement) {
		const handleMouseEnter = () => toastStore.pause('hover');
		const handleMouseLeave = () => toastStore.resume('hover');
		const handleFocusIn = () => toastStore.pause('focus');
		const handleFocusOut = (e: FocusEvent) => {
			const next = e.relatedTarget;
			if (!(next instanceof Node) || !node.contains(next)) {
				toastStore.resume('focus');
			}
		};

		node.addEventListener('mouseenter', handleMouseEnter);
		node.addEventListener('mouseleave', handleMouseLeave);
		node.addEventListener('focusin', handleFocusIn);
		node.addEventListener('focusout', handleFocusOut);

		return () => {
			node.removeEventListener('mouseenter', handleMouseEnter);
			node.removeEventListener('mouseleave', handleMouseLeave);
			node.removeEventListener('focusin', handleFocusIn);
			node.removeEventListener('focusout', handleFocusOut);
			toastStore.resume('hover');
			toastStore.resume('focus');
		};
	}
</script>

{#if toastStore.message}
	<div class={['toast', toastStore.tone === 'error' && 'toast-error']} {@attach attachToast}>
		{#if toastStore.tone === 'error'}
			<span class="toast-icon">
				<Icon name="alert-circle" size={16} />
			</span>
		{/if}
		<span class="toast-message">{toastStore.message}</span>
		<button
			type="button"
			class="toast-dismiss"
			aria-label="Dismiss notification"
			onclick={() => toastStore.dismiss()}
		>
			<Icon name="x" size={14} />
		</button>
	</div>
{/if}

<style>
	.toast {
		position: fixed;
		inset-block-start: var(--md-sys-space-3-5);
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: var(--z-toast);
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-2);
		inline-size: max-content;
		max-inline-size: min(32rem, calc(100vw - var(--md-sys-space-6)));
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		color: var(--md-sys-color-inverse-on-surface);
		background: var(--md-sys-color-inverse-surface);
		border: 1px solid color-mix(in oklch, var(--md-sys-color-inverse-on-surface) 14%, transparent);
		padding-block: var(--md-sys-space-1-5);
		padding-inline-start: var(--md-sys-space-3-5);
		padding-inline-end: var(--md-sys-space-1-5);
		border-radius: var(--md-sys-shape-corner-large);
		box-shadow: var(--md-sys-elevation-level3);
		animation: toast-in var(--motion) ease-out;
	}

	@media (max-width: 640px) {
		.toast {
			inset-block-start: auto;
			inset-block-end: calc(var(--md-sys-space-4) + 4.5rem);
		}
	}

	.toast-error {
		color: var(--md-sys-color-error);
		background: var(--md-sys-color-error-container);
		border-color: color-mix(in oklch, var(--md-sys-color-error) 35%, transparent);
	}

	.toast-icon {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
	}

	.toast-message {
		text-wrap: pretty;
	}

	.toast-dismiss {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		inline-size: 1.75rem;
		block-size: 1.75rem;
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--md-sys-shape-corner-full);
		background: transparent;
		color: inherit;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			opacity var(--motion) ease;
	}

	.toast-dismiss:hover {
		background: color-mix(in oklch, currentColor 14%, transparent);
	}

	.toast-dismiss:focus-visible {
		outline: 2px solid var(--md-sys-color-inverse-on-surface);
		outline-offset: 2px;
		box-shadow: 0 0 0 2px var(--md-sys-color-inverse-surface);
	}

	.toast-error .toast-dismiss:focus-visible {
		outline-color: var(--md-sys-color-error);
		box-shadow: 0 0 0 2px var(--md-sys-color-error-container);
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
