<script lang="ts">
	import { announceAssertive, announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import {
		activeFocusableElement,
		isFocusableElement,
		restoreFocusAfterTick,
		type FocusCandidate
	} from '#lib/a11y/focus.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { getTopOpenModalDialog, subscribeModalStack } from '#lib/ui/modal-stack.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';

	const MODAL_FOCUSABLE_SELECTOR = [
		'button:not(:disabled):not([tabindex="-1"])',
		'[href]:not([tabindex="-1"])',
		'input:not(:disabled):not([type="hidden"]):not([tabindex="-1"])',
		'select:not(:disabled):not([tabindex="-1"])',
		'textarea:not(:disabled):not([tabindex="-1"])',
		'[tabindex]:not([tabindex="-1"])'
	].join(', ');

	const focusRegistry = useFocusRegistry();
	let lastAnnouncedId = 0;
	let toastNode: HTMLDivElement | null = null;
	let lastExternalFocus: HTMLElement | null = null;
	let focusInsideToast = false;

	function showToastPopover(node: HTMLElement) {
		if (typeof node.showPopover !== 'function') return;
		try {
			if (node.matches(':popover-open')) return;
		} catch {
			// Proceed to showPopover when :popover-open selector is unsupported
		}
		try {
			node.showPopover();
		} catch {
			// Ignore if Popover API is unavailable or node is already showing
		}
	}

	function hideToastPopover(node: HTMLElement) {
		if (typeof node.hidePopover !== 'function') return;
		try {
			if (!node.matches(':popover-open')) return;
		} catch {
			// Proceed to hidePopover when :popover-open selector is unsupported
		}
		try {
			node.hidePopover();
		} catch {
			// Ignore if already hidden or detached
		}
	}

	function findModalFallback(dialog: HTMLDialogElement, excludeNode: HTMLElement | null) {
		const candidates = dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR);
		for (const candidate of candidates) {
			if (excludeNode?.contains(candidate)) continue;
			if (isFocusableElement(candidate)) return candidate;
		}
		return isFocusableElement(dialog) ? dialog : null;
	}

	function buildRestoreCandidates(
		priorFocus: HTMLElement | null,
		excludeNode: HTMLElement | null
	): FocusCandidate[] {
		return [
			() => {
				const modal = getTopOpenModalDialog();
				return modal ? (priorFocus && modal.contains(priorFocus) ? priorFocus : null) : priorFocus;
			},
			() => {
				const modal = getTopOpenModalDialog();
				return modal ? findModalFallback(modal, excludeNode) : null;
			},
			focusTarget('workspace-canvas'),
			focusTarget('workspace-main'),
			focusTarget('simple-main')
		];
	}

	function dismissToast() {
		const node = toastNode;
		const shouldRestoreFocus = Boolean(
			node && (focusInsideToast || node.contains(document.activeElement))
		);
		const priorFocus = lastExternalFocus;
		focusInsideToast = false;
		toastStore.dismiss();
		if (shouldRestoreFocus) {
			void restoreFocusAfterTick(buildRestoreCandidates(priorFocus, node), {
				registry: focusRegistry
			});
		}
	}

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
			e.preventDefault();
			dismissToast();
		};

		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
		};
	});

	function attachToast(node: HTMLDivElement) {
		toastNode = node;
		const currentActive = activeFocusableElement();
		lastExternalFocus = currentActive && !node.contains(currentActive) ? currentActive : null;
		focusInsideToast = node.contains(document.activeElement);

		let homeAnchor: Comment | null = null;

		const syncHostAndTopLayer = () => {
			const targetModal = getTopOpenModalDialog();
			if (targetModal) {
				if (!homeAnchor && node.parentNode) {
					homeAnchor = document.createComment('toast-portal-anchor');
					node.parentNode.insertBefore(homeAnchor, node);
				}
				if (node.parentNode !== targetModal) {
					targetModal.appendChild(node);
				}
				showToastPopover(node);
				return;
			}
			if (homeAnchor?.parentNode && node.parentNode !== homeAnchor.parentNode) {
				homeAnchor.parentNode.insertBefore(node, homeAnchor);
			}
			if (node.isConnected) {
				showToastPopover(node);
			}
		};

		const unsubscribeModalStack = subscribeModalStack(syncHostAndTopLayer);
		syncHostAndTopLayer();

		const handleDocumentFocusIn = (e: FocusEvent) => {
			const target = e.target;
			if (target instanceof HTMLElement && !node.contains(target) && target !== document.body) {
				lastExternalFocus = target;
			}
		};

		const handleMouseEnter = () => toastStore.pause('hover');
		const handleMouseLeave = () => toastStore.resume('hover');
		const handleFocusIn = (e: FocusEvent) => {
			const prior = e.relatedTarget;
			if (prior instanceof HTMLElement && !node.contains(prior) && prior !== document.body) {
				lastExternalFocus = prior;
			}
			focusInsideToast = true;
			toastStore.pause('focus');
		};
		const handleFocusOut = (e: FocusEvent) => {
			const next = e.relatedTarget;
			if (!(next instanceof Node) || !node.contains(next)) {
				focusInsideToast = false;
				toastStore.resume('focus');
			}
		};

		document.addEventListener('focusin', handleDocumentFocusIn, true);
		node.addEventListener('mouseenter', handleMouseEnter);
		node.addEventListener('mouseleave', handleMouseLeave);
		node.addEventListener('focusin', handleFocusIn);
		node.addEventListener('focusout', handleFocusOut);

		return () => {
			const shouldRestoreFocus = focusInsideToast && toastStore.message === null;
			const priorFocus = lastExternalFocus;
			focusInsideToast = false;
			if (toastNode === node) {
				toastNode = null;
			}
			lastExternalFocus = null;
			unsubscribeModalStack();
			document.removeEventListener('focusin', handleDocumentFocusIn, true);
			node.removeEventListener('mouseenter', handleMouseEnter);
			node.removeEventListener('mouseleave', handleMouseLeave);
			node.removeEventListener('focusin', handleFocusIn);
			node.removeEventListener('focusout', handleFocusOut);
			hideToastPopover(node);
			homeAnchor?.remove();
			homeAnchor = null;
			toastStore.resume('hover');
			toastStore.resume('focus');
			if (shouldRestoreFocus) {
				void restoreFocusAfterTick(buildRestoreCandidates(priorFocus, node), {
					registry: focusRegistry
				});
			}
		};
	}
</script>

{#if toastStore.message}
	<div
		class={['toast', toastStore.tone === 'error' && 'toast-error']}
		popover="manual"
		{@attach attachToast}
	>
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
			onclick={dismissToast}
		>
			<Icon name="x" size={14} />
		</button>
	</div>
{/if}

<style>
	.toast {
		position: fixed;
		inset: auto;
		margin: 0;
		overflow: visible;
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
