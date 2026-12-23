import { flushSync } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import '#lib/styles/index.css';
import { resetToast, showToast, toastStore } from '#lib/ui/toast.svelte.ts';
import LiveAnnouncer from './LiveAnnouncer.svelte';
import ModalDialog from './ModalDialog.svelte';
import Toast from './Toast.svelte';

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

	it('dismisses immediately when the Close button is activated', async () => {
		await render(LiveAnnouncer);
		await render(Toast);

		showToast('Could not read that image', { tone: 'error' });
		flushSync();

		const dismissBtn = page.getByRole('button', { name: 'Dismiss notification' });
		await expect.element(dismissBtn).toBeVisible();
		await dismissBtn.click();
		flushSync();

		expect(toastStore.message).toBeNull();
		expect(document.querySelector('.toast')).toBeNull();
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

	it('yields Escape handling to an open ModalDialog so the toast stays visible', async () => {
		await render(LiveAnnouncer);
		await render(Toast);

		const onClose = vi.fn();
		const { unmount } = await render(ModalDialog, {
			open: true,
			ariaLabel: 'Test modal',
			onClose,
			children: (() => {}) as never
		});

		try {
			showToast('Could not read that image', { tone: 'error' });
			flushSync();
			expect(document.querySelector('dialog[open]')).not.toBeNull();
			expect(document.querySelector('.toast')).not.toBeNull();

			window.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
			);
			flushSync();

			expect(toastStore.message).toBe('Could not read that image');
			expect(document.querySelector('.toast')).not.toBeNull();
		} finally {
			await unmount();
		}
	});
});
