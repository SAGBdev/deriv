<script lang="ts">
	import type { Snippet } from 'svelte';
	import { useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import {
		activeFocusableElement,
		isFocusableElement,
		restoreFocusAfterTick,
		type FocusCandidate
	} from '#lib/a11y/focus.ts';
	import { registerModalDialog } from '#lib/ui/modal-stack.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';

	interface DialogSlotIds {
		titleId: string;
		descriptionId: string;
	}

	interface Props {
		open: boolean;
		onClose: () => void;
		ariaLabel?: string;
		hasDescription?: boolean;
		initialFocusSelector?: string;
		fallbackFocus?: FocusCandidate | readonly FocusCandidate[];
		sheet?: boolean;
		class?: string;
		onpointerdown?: (e: PointerEvent) => void;
		children: Snippet<[DialogSlotIds]>;
	}

	const FOCUSABLE_SELECTOR = [
		'button:not(:disabled):not([tabindex="-1"])',
		'[href]:not([tabindex="-1"])',
		'input:not(:disabled):not([type="hidden"]):not([tabindex="-1"])',
		'select:not(:disabled):not([tabindex="-1"])',
		'textarea:not(:disabled):not([tabindex="-1"])',
		'[tabindex]:not([tabindex="-1"])'
	].join(', ');

	let {
		open,
		onClose,
		ariaLabel,
		hasDescription = false,
		initialFocusSelector,
		fallbackFocus,
		sheet = false,
		class: className = '',
		onpointerdown,
		children
	}: Props = $props();

	const uid = $props.id();
	const titleId = `${uid}-title`;
	const descriptionId = `${uid}-desc`;
	const focusRegistry = useFocusRegistry();

	const computedLabelledBy = $derived(ariaLabel ? undefined : titleId);
	const computedDescribedBy = $derived(hasDescription ? descriptionId : undefined);

	function isCandidateList(
		value: FocusCandidate | readonly FocusCandidate[]
	): value is readonly FocusCandidate[] {
		return Array.isArray(value);
	}

	function getFallbackCandidates(): FocusCandidate[] {
		const list: FocusCandidate[] = [];
		if (fallbackFocus !== undefined) {
			if (isCandidateList(fallbackFocus)) {
				list.push(...fallbackFocus);
			} else {
				list.push(fallbackFocus);
			}
		}
		return list;
	}

	let suppressNextCancel = false;
	let cancelResetTimer: ReturnType<typeof setTimeout> | null = null;

	function clearCancelResetTimer() {
		if (cancelResetTimer !== null) {
			clearTimeout(cancelResetTimer);
			cancelResetTimer = null;
		}
	}

	function attachDialog(dialog: HTMLDialogElement) {
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;

		if (!dialog.open) {
			dialog.showModal();
		}

		const preferred = initialFocusSelector
			? dialog.querySelector<HTMLElement>(initialFocusSelector)
			: null;
		const fallback = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
		(preferred ?? fallback ?? dialog).focus();

		const unregisterModal = registerModalDialog(dialog);

		return () => {
			clearCancelResetTimer();
			suppressNextCancel = false;
			if (dialog.open) {
				dialog.close();
			}
			unregisterModal();
			if (isFocusableElement(previousFocus)) {
				previousFocus.focus();
			}
			const fallbackCandidates = getFallbackCandidates();
			if (fallbackCandidates.length > 0) {
				void restoreFocusAfterTick(
					[
						() => (isFocusableElement(previousFocus) ? previousFocus : null),
						activeFocusableElement,
						...fallbackCandidates
					],
					{ registry: focusRegistry }
				);
			}
		};
	}

	function handleCancel(e: Event) {
		e.preventDefault();
		if (toastStore.message !== null) {
			toastStore.dismiss();
			return;
		}
		if (suppressNextCancel) {
			suppressNextCancel = false;
			clearCancelResetTimer();
			return;
		}
		onClose();
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			if (e.defaultPrevented) return;
			if (toastStore.message !== null) {
				e.preventDefault();
				suppressNextCancel = true;
				clearCancelResetTimer();
				toastStore.dismiss();
			} else {
				suppressNextCancel = false;
				clearCancelResetTimer();
			}
		}
	}

	function handleKeyUp(e: KeyboardEvent) {
		if (e.key === 'Escape' && suppressNextCancel) {
			clearCancelResetTimer();
			cancelResetTimer = setTimeout(() => {
				cancelResetTimer = null;
				suppressNextCancel = false;
			}, 0);
		}
	}

	function handleBackdropClick(e: MouseEvent) {
		if (e.target === e.currentTarget) {
			onClose();
		}
	}
</script>

{#if open}
	<dialog
		class={['modal-dialog', { sheet }, className]}
		aria-label={ariaLabel}
		aria-labelledby={computedLabelledBy}
		aria-describedby={computedDescribedBy}
		tabindex="-1"
		{@attach attachDialog}
		oncancel={handleCancel}
		onkeydown={handleKeyDown}
		onkeyup={handleKeyUp}
		onclick={handleBackdropClick}
		{onpointerdown}
	>
		{@render children({ titleId, descriptionId })}
	</dialog>
{/if}

<style>
	.modal-dialog {
		margin: auto;
		padding: 0;
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-extra-large);
		background: var(--md-sys-color-surface-container-lowest);
		color: var(--md-sys-color-on-surface);
		box-shadow: var(--md-sys-elevation-level3);
	}

	.modal-dialog[open] {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.modal-dialog:modal {
		overscroll-behavior: contain;
	}

	.modal-dialog::backdrop {
		background: var(--md-sys-color-scrim);
		backdrop-filter: blur(4px);
		overscroll-behavior: contain;
	}

	.modal-dialog.sheet {
		max-inline-size: 100vw;
		margin-block-end: 0;
		border-end-start-radius: 0;
		border-end-end-radius: 0;
		border-start-start-radius: var(--md-sys-shape-corner-large);
		border-start-end-radius: var(--md-sys-shape-corner-large);
	}

	@media (min-width: 40rem) {
		.modal-dialog.sheet {
			margin: auto;
			border-radius: var(--md-sys-shape-corner-extra-large);
		}
	}
</style>
