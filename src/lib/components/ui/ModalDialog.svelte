<script lang="ts">
	import type { Snippet } from 'svelte';
	import {
		isFocusableElement,
		restoreFocusAfterTick,
		type FocusCandidate
	} from '#lib/a11y/focus.ts';

	interface DialogSlotIds {
		titleId: string;
		descriptionId: string;
	}

	interface Props {
		open: boolean;
		onClose: () => void;
		ariaLabel?: string;
		ariaLabelledBy?: string;
		ariaDescribedBy?: string;
		hasDescription?: boolean;
		initialFocusSelector?: string;
		fallbackFocusSelector?: string;
		fallbackFocus?: FocusCandidate | readonly FocusCandidate[];
		class?: string;
		viewTransitionName?: string;
		ondblclick?: (e: MouseEvent) => void;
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
		ariaLabelledBy,
		ariaDescribedBy,
		hasDescription = false,
		initialFocusSelector,
		fallbackFocusSelector,
		fallbackFocus,
		class: className = '',
		viewTransitionName,
		ondblclick,
		onpointerdown,
		children
	}: Props = $props();

	const uid = $props.id();
	const titleId = `${uid}-title`;
	const descriptionId = `${uid}-desc`;

	const computedLabelledBy = $derived(ariaLabel ? undefined : (ariaLabelledBy ?? titleId));
	const computedDescribedBy = $derived(
		ariaDescribedBy ?? (hasDescription ? descriptionId : undefined)
	);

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
		if (fallbackFocusSelector) {
			list.push(fallbackFocusSelector);
		}
		return list;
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

		return () => {
			if (dialog.open) {
				dialog.close();
			}
			if (isFocusableElement(previousFocus)) {
				previousFocus.focus();
			}
			const fallbackCandidates = getFallbackCandidates();
			if (fallbackCandidates.length > 0) {
				void restoreFocusAfterTick([
					() => (isFocusableElement(previousFocus) ? previousFocus : null),
					() =>
						document.activeElement instanceof HTMLElement &&
						document.activeElement !== document.body &&
						isFocusableElement(document.activeElement)
							? document.activeElement
							: null,
					...fallbackCandidates
				]);
			}
		};
	}

	function handleCancel(e: Event) {
		e.preventDefault();
		onClose();
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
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
		class={['modal-dialog', className]}
		style:view-transition-name={viewTransitionName}
		aria-label={ariaLabel}
		aria-labelledby={computedLabelledBy}
		aria-describedby={computedDescribedBy}
		tabindex="-1"
		{@attach attachDialog}
		oncancel={handleCancel}
		onkeydown={handleKeyDown}
		onclick={handleBackdropClick}
		{ondblclick}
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

	.modal-dialog::backdrop {
		background: var(--md-sys-color-scrim);
		backdrop-filter: blur(4px);
	}
</style>
