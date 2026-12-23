import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetToast, showToast, toastStore, ToastStore } from './toast.svelte';

describe('ToastStore', () => {
	afterEach(() => {
		resetToast();
		vi.useRealTimers();
	});

	it('shows a toast message and clears it after the timeout', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		expect(toast.message).toBeNull();
		toast.show('Saved');
		expect(toast.message).toBe('Saved');

		vi.advanceTimersByTime(999);
		expect(toast.message).toBe('Saved');

		vi.advanceTimersByTime(1);
		expect(toast.message).toBeNull();
	});

	it('replaces the active timer when a new toast is shown', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		toast.show('First');
		vi.advanceTimersByTime(700);
		toast.show('Second');

		vi.advanceTimersByTime(500);
		expect(toast.message).toBe('Second');

		vi.advanceTimersByTime(500);
		expect(toast.message).toBeNull();
	});

	it('cancels pending timers on clear() and dispose()', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		toast.show('First');
		toast.clear();
		expect(toast.message).toBeNull();

		toast.show('Second');
		toast.dispose();
		vi.advanceTimersByTime(2000);
		expect(toast.message).toBe('Second');
	});

	it('resets the shared toastStore singleton via resetToast()', () => {
		vi.useFakeTimers();
		toastStore.show('Shared');
		expect(toastStore.message).toBe('Shared');
		resetToast();
		expect(toastStore.message).toBeNull();
	});

	it('keeps error toasts persistent until manually dismissed and cancels prior status timers', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		toast.show('Copied raw LaTeX', { tone: 'status' });
		vi.advanceTimersByTime(400);

		toast.show('Clipboard access blocked', { tone: 'error' });
		expect(toast.message).toBe('Clipboard access blocked');
		expect(toast.tone).toBe('error');

		vi.advanceTimersByTime(60_000);
		expect(toast.message).toBe('Clipboard access blocked');
		expect(toast.tone).toBe('error');

		toast.dismiss();
		expect(toast.message).toBeNull();
		expect(toast.tone).toBe('status');
	});

	it('pauses status toast countdown and resumes remaining time accurately', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		toast.show('Flushed 1 model cache', { tone: 'status' });
		vi.advanceTimersByTime(400);

		toast.pause('hover');
		expect(toast.isPaused).toBe(true);
		vi.advanceTimersByTime(5000);
		expect(toast.message).toBe('Flushed 1 model cache');

		toast.resume('hover');
		expect(toast.isPaused).toBe(false);
		vi.advanceTimersByTime(599);
		expect(toast.message).toBe('Flushed 1 model cache');

		vi.advanceTimersByTime(1);
		expect(toast.message).toBeNull();
	});

	it('keeps status toast paused until both hover and focus leave', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		toast.show('Copied raw LaTeX', { tone: 'status' });
		vi.advanceTimersByTime(300);

		toast.pause('hover');
		toast.pause('focus');
		vi.advanceTimersByTime(3000);
		expect(toast.message).toBe('Copied raw LaTeX');

		// Hover leaves, but focus is still inside the toast
		toast.resume('hover');
		expect(toast.isPaused).toBe(true);
		vi.advanceTimersByTime(3000);
		expect(toast.message).toBe('Copied raw LaTeX');

		// Focus leaves -> remaining 700ms resumes
		toast.resume('focus');
		expect(toast.isPaused).toBe(false);
		vi.advanceTimersByTime(699);
		expect(toast.message).toBe('Copied raw LaTeX');

		vi.advanceTimersByTime(1);
		expect(toast.message).toBeNull();
	});

	it('keeps a replacement status toast paused when the pointer is already hovering', () => {
		vi.useFakeTimers();
		const toast = new ToastStore(1000);

		toast.show('First', { tone: 'status' });
		toast.pause('hover');
		toast.show('Second', { tone: 'status' });

		vi.advanceTimersByTime(3000);
		expect(toast.message).toBe('Second');

		toast.resume('hover');
		vi.advanceTimersByTime(1000);
		expect(toast.message).toBeNull();
	});

	it('exposes showToast() helper and increments id on repeated identical messages', () => {
		vi.useFakeTimers();
		showToast('Could not read that image', { tone: 'error' });
		const firstId = toastStore.id;
		expect(toastStore.message).toBe('Could not read that image');
		expect(toastStore.tone).toBe('error');

		showToast('Could not read that image', { tone: 'error' });
		expect(toastStore.id).toBeGreaterThan(firstId);
	});
});
