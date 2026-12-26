import { flushSync, createRawSnippet } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import '#lib/styles/index.css';
import { resetToast, showToast, toastStore } from '#lib/ui/toast.svelte.ts';
import LiveAnnouncer from './LiveAnnouncer.svelte';
import ModalDialog from './ModalDialog.svelte';
import Toast from './Toast.svelte';

function createModalContentSnippet(buttonLabel: string, onClick?: () => void) {
	return createRawSnippet<[{ titleId: string; descriptionId: string }]>((getIds) => ({
		render: () => {
			const { titleId } = getIds();
			return `<div style="padding:1rem"><h2 id="${titleId}">Test modal</h2><button type="button" data-modal-action>${buttonLabel}</button></div>`;
		},
		setup: (node) => {
			const btn = node.querySelector<HTMLButtonElement>('[data-modal-action]');
			if (!btn || !onClick) return;
			btn.addEventListener('click', onClick);
			return () => {
				btn.removeEventListener('click', onClick);
			};
		}
	}));
}

describe('Toast', () => {
	beforeEach(() => {
		resetAnnouncer();
		resetToast();
	});

	afterEach(() => {
		resetToast();
		resetAnnouncer();
		vi.useRealTimers();
	});

	it('announces status toasts politely without stealing focus or duplicating aria-live', async () => {
		const trigger = document.createElement('button');
		trigger.type = 'button';
		trigger.textContent = 'Copy LaTeX';
		document.body.appendChild(trigger);
		trigger.focus();

		try {
			await render(LiveAnnouncer);
			await render(Toast);

			showToast('Copied raw LaTeX', { tone: 'status', durationMs: 4000 });
			flushSync();

			const toastEl = document.querySelector<HTMLElement>('.toast');
			expect(toastEl).not.toBeNull();
			expect(toastEl?.getAttribute('popover')).toBe('manual');
			expect(toastEl?.matches(':popover-open')).toBe(true);
			expect(toastEl?.classList.contains('toast-error')).toBe(false);
			expect(toastEl?.getAttribute('aria-live')).toBeNull();
			expect(toastEl?.getAttribute('role')).toBeNull();

			// Focus remains on the triggering control (WCAG 2.2 SC 4.1.3)
			expect(document.activeElement).toBe(trigger);

			// Announced politely through the global LiveAnnouncer
			await expect.element(page.getByRole('status')).toHaveTextContent('Copied raw LaTeX');
			await expect.element(page.getByRole('alert')).toHaveTextContent('');

			// Semantic dismiss button with accessible name and comfortable hit target
			const dismissBtn = page.getByRole('button', { name: 'Dismiss notification' });
			await expect.element(dismissBtn).toBeVisible();
			const rect = dismissBtn.element().getBoundingClientRect();
			expect(rect.width).toBeGreaterThanOrEqual(24);
			expect(rect.height).toBeGreaterThanOrEqual(24);
		} finally {
			trigger.remove();
		}
	});

	it('renders persistent error toasts with assertive announcements and no auto-dismiss', async () => {
		vi.useFakeTimers();

		await render(LiveAnnouncer);
		await render(Toast);

		showToast('Clipboard access blocked', { tone: 'error' });
		flushSync();

		const toastEl = document.querySelector<HTMLElement>('.toast');
		expect(toastEl).not.toBeNull();
		expect(toastEl?.classList.contains('toast-error')).toBe(true);
		expect(toastEl?.querySelector('.toast-icon svg')).not.toBeNull();

		expect(document.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
			'Clipboard access blocked'
		);
		expect(document.querySelector('[role="status"]')?.textContent?.trim()).toBe('');

		// Must not auto-dismiss even after a long elapsed duration
		vi.advanceTimersByTime(30_000);
		flushSync();
		expect(toastStore.message).toBe('Clipboard access blocked');
		expect(document.querySelector('.toast')).not.toBeNull();
	});

	it('pauses status countdown on hover and focus, and resumes only after both leave', async () => {
		vi.useFakeTimers();

		await render(LiveAnnouncer);
		await render(Toast);

		showToast('Flushed 1 model cache', { tone: 'status', durationMs: 1000 });
		flushSync();

		const toastEl = document.querySelector<HTMLElement>('.toast');
		expect(toastEl).not.toBeNull();
		const dismissBtn = document.querySelector<HTMLButtonElement>('.toast-dismiss');
		expect(dismissBtn).not.toBeNull();

		vi.advanceTimersByTime(400);

		// Hover pauses countdown
		toastEl!.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
		vi.advanceTimersByTime(5000);
		flushSync();
		expect(toastStore.message).toBe('Flushed 1 model cache');

		// Focus dismiss button while hovered
		dismissBtn!.focus();
		expect(document.activeElement).toBe(dismissBtn);

		// Pointer leaves, but keyboard focus is still on Close button -> must stay paused
		toastEl!.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
		vi.advanceTimersByTime(5000);
		flushSync();
		expect(toastStore.message).toBe('Flushed 1 model cache');

		// Focus leaves -> remaining 600ms resumes
		dismissBtn!.blur();
		vi.advanceTimersByTime(599);
		flushSync();
		expect(toastStore.message).toBe('Flushed 1 model cache');

		vi.advanceTimersByTime(1);
		flushSync();
		expect(toastStore.message).toBeNull();
		expect(document.querySelector('.toast')).toBeNull();
	});

	it('dismisses immediately when the Close button is activated and restores focus to the prior control', async () => {
		const trigger = document.createElement('button');
		trigger.type = 'button';
		trigger.textContent = 'Trigger';
		document.body.appendChild(trigger);
		trigger.focus();

		try {
			await render(LiveAnnouncer);
			await render(Toast);

			// Click dismissal
			showToast('Could not read that image', { tone: 'error' });
			flushSync();

			const dismissBtn = page.getByRole('button', { name: 'Dismiss notification' });
			await expect.element(dismissBtn).toBeVisible();
			await dismissBtn.click();
			flushSync();

			expect(toastStore.message).toBeNull();
			expect(document.querySelector('.toast')).toBeNull();
			await expect.poll(() => document.activeElement).toBe(trigger);

			// Enter activation
			showToast('Enter dismissal test', { tone: 'error' });
			flushSync();
			const enterDismiss = document.querySelector<HTMLButtonElement>('.toast-dismiss')!;
			enterDismiss.focus();
			expect(document.activeElement).toBe(enterDismiss);
			await userEvent.keyboard('{Enter}');
			flushSync();

			expect(toastStore.message).toBeNull();
			await expect.poll(() => document.activeElement).toBe(trigger);

			// Space activation
			showToast('Space dismissal test', { tone: 'error' });
			flushSync();
			const spaceDismiss = document.querySelector<HTMLButtonElement>('.toast-dismiss')!;
			spaceDismiss.focus();
			expect(document.activeElement).toBe(spaceDismiss);
			await userEvent.keyboard(' ');
			flushSync();

			expect(toastStore.message).toBeNull();
			await expect.poll(() => document.activeElement).toBe(trigger);
		} finally {
			trigger.remove();
		}
	});

	it('falls back to registered route focus target when prior control unmounts or disables', async () => {
		const focusRegistry = createFocusRegistry();
		const fallbackEl = document.createElement('canvas');
		fallbackEl.tabIndex = 0;
		const trigger = document.createElement('button');
		trigger.type = 'button';
		trigger.textContent = 'Temporary action';
		document.body.append(fallbackEl, trigger);
		const unregisterFallback = focusRegistry.register('workspace-canvas', fallbackEl);

		try {
			await render(LiveAnnouncer);
			await render(Toast, {
				context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, focusRegistry]])
			});

			trigger.focus();
			showToast('Action failed', { tone: 'error' });
			flushSync();

			const dismissBtn = document.querySelector<HTMLButtonElement>('.toast-dismiss')!;
			dismissBtn.focus();
			trigger.remove();

			await userEvent.keyboard('{Enter}');
			flushSync();

			expect(toastStore.message).toBeNull();
			await expect.poll(() => document.activeElement).toBe(fallbackEl);

			// Disabled prior element also falls back to the registry target
			const disabledTrigger = document.createElement('button');
			disabledTrigger.type = 'button';
			disabledTrigger.textContent = 'Now disabled';
			document.body.appendChild(disabledTrigger);
			disabledTrigger.focus();

			showToast('Disabled trigger test', { tone: 'error' });
			flushSync();

			const dismissBtn2 = document.querySelector<HTMLButtonElement>('.toast-dismiss')!;
			dismissBtn2.focus();
			disabledTrigger.disabled = true;

			await userEvent.keyboard('{Enter}');
			flushSync();

			expect(toastStore.message).toBeNull();
			await expect.poll(() => document.activeElement).toBe(fallbackEl);
			disabledTrigger.remove();
		} finally {
			unregisterFallback();
			fallbackEl.remove();
			trigger.remove();
		}
	});

	it('dismisses on Escape when no modal dialog is open without moving focus', async () => {
		const activeBtn = document.createElement('button');
		activeBtn.type = 'button';
		activeBtn.textContent = 'Toolbar action';
		document.body.appendChild(activeBtn);
		activeBtn.focus();

		try {
			await render(LiveAnnouncer);
			await render(Toast);

			showToast('Cache API unavailable on this origin', { tone: 'error' });
			flushSync();
			expect(document.querySelector('.toast')).not.toBeNull();

			window.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
			);
			flushSync();

			expect(toastStore.message).toBeNull();
			expect(document.querySelector('.toast')).toBeNull();
			expect(document.activeElement).toBe(activeBtn);
		} finally {
			activeBtn.remove();
		}
	});

	it('portals toast into open ModalDialog above backdrop, stays clickable, and dismisses before modal on Escape', async () => {
		await render(LiveAnnouncer);
		await render(Toast);

		const onClose = vi.fn();
		const { unmount } = await render(ModalDialog, {
			open: true,
			onClose,
			children: createModalContentSnippet('Flush cache')
		});

		try {
			const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!;
			const modalBtn = dialog.querySelector<HTMLButtonElement>('[data-modal-action]')!;
			expect(dialog).not.toBeNull();
			expect(document.activeElement).toBe(modalBtn);

			showToast('Flushed 1 model cache', { tone: 'status', durationMs: 10_000 });
			flushSync();

			const toastEl = document.querySelector<HTMLElement>('.toast')!;
			const dismissBtn = toastEl.querySelector<HTMLButtonElement>('.toast-dismiss')!;
			expect(toastEl).not.toBeNull();
			expect(dialog.contains(toastEl)).toBe(true);
			expect(toastEl.matches(':popover-open')).toBe(true);
			expect(document.activeElement).toBe(modalBtn);
			await expect.element(page.getByRole('status')).toHaveTextContent('Flushed 1 model cache');

			// Verify hit-testing reaches .toast-dismiss above modal backdrop
			const dismissRect = dismissBtn.getBoundingClientRect();
			const hit = document.elementFromPoint(
				dismissRect.left + dismissRect.width / 2,
				dismissRect.top + dismissRect.height / 2
			);
			expect(hit && dismissBtn.contains(hit)).toBe(true);

			// Pointer click works and restores focus inside the modal
			dismissBtn.focus();
			expect(document.activeElement).toBe(dismissBtn);
			await page.getByRole('button', { name: 'Dismiss notification' }).click();
			flushSync();

			expect(toastStore.message).toBeNull();
			expect(onClose).not.toHaveBeenCalled();
			await expect.poll(() => document.activeElement).toBe(modalBtn);

			// First Escape dismisses toast without closing modal; second Escape closes modal
			showToast('Could not read that image', { tone: 'error' });
			flushSync();
			expect(dialog.contains(document.querySelector('.toast'))).toBe(true);

			await userEvent.keyboard('{Escape}');
			flushSync();

			expect(toastStore.message).toBeNull();
			expect(document.querySelector('.toast')).toBeNull();
			expect(onClose).not.toHaveBeenCalled();

			// Synthetic cancel event while a toast is open also dismisses toast first
			showToast('Second modal toast', { tone: 'error' });
			flushSync();
			dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
			flushSync();
			expect(toastStore.message).toBeNull();
			expect(onClose).not.toHaveBeenCalled();

			// Next Escape closes the modal
			await userEvent.keyboard('{Escape}');
			flushSync();
			expect(onClose).toHaveBeenCalledTimes(1);
		} finally {
			await unmount();
		}
	});

	it('moves an already-visible toast into a newly opened ModalDialog and returns it when the modal closes', async () => {
		await render(LiveAnnouncer);
		await render(Toast);

		showToast('Persistent error before modal', { tone: 'error' });
		flushSync();

		const toastEl = document.querySelector<HTMLElement>('.toast')!;
		expect(toastEl.matches(':popover-open')).toBe(true);
		expect(toastEl.closest('dialog')).toBeNull();

		const onClose = vi.fn();
		const renderedModal = await render(ModalDialog, {
			open: true,
			onClose,
			children: createModalContentSnippet('Inside modal')
		});

		try {
			const dialog = document.querySelector<HTMLDialogElement>('dialog[open]')!;
			expect(dialog.contains(toastEl)).toBe(true);
			expect(toastEl.matches(':popover-open')).toBe(true);

			await renderedModal.rerender({
				open: false,
				onClose,
				children: createModalContentSnippet('Inside modal')
			});
			flushSync();

			expect(toastEl.isConnected).toBe(true);
			expect(toastEl.closest('dialog')).toBeNull();
			expect(toastEl.matches(':popover-open')).toBe(true);
		} finally {
			await renderedModal.unmount();
		}
	});
});
