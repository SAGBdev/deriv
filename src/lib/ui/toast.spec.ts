import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetToast, toastStore, ToastStore } from './toast.svelte';

describe('ToastStore', () => {
	afterEach(() => {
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
});
