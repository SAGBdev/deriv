import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import CameraCaptureModal from './CameraCaptureModal.svelte';

describe('CameraCaptureModal', () => {
	beforeEach(() => {
		resetAnnouncer();
	});

	it('renders dialog when open and closes on close button click', async () => {
		const onClose = vi.fn();
		const onCapture = vi.fn();

		await render(CameraCaptureModal, {
			open: true,
			onClose,
			onCapture
		});

		await expect.element(page.getByRole('dialog', { name: 'Capture formula photo' })).toBeVisible();
		await page.getByRole('button', { name: 'Close camera' }).click();
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('passes captured file from native camera input to onCapture and closes', async () => {
		const onClose = vi.fn();
		const onCapture = vi.fn();

		const { container } = await render(CameraCaptureModal, {
			open: true,
			onClose,
			onCapture
		});

		const input = container.querySelector(
			'input[type="file"][capture="environment"]'
		) as HTMLInputElement;
		expect(input).not.toBeNull();
		expect(input.getAttribute('tabindex')).toBe('-1');
		expect(input.getAttribute('aria-hidden')).toBe('true');

		const video = container.querySelector('video');
		if (video) {
			expect(video.getAttribute('aria-label')).toBe('Live camera preview');
		}

		const file = new File(['fake-image'], 'formula.png', { type: 'image/png' });
		const dt = new DataTransfer();
		dt.items.add(file);
		input.files = dt.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));

		await vi.waitFor(() => {
			expect(onCapture).toHaveBeenCalledTimes(1);
		});
		expect(onCapture).toHaveBeenCalledWith(file);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('announces camera permission errors assertively and exposes inline role="alert"', async () => {
		const getUserMedia = vi.fn().mockRejectedValue(new Error('Camera permission denied'));
		vi.spyOn(navigator, 'mediaDevices', 'get').mockReturnValue({
			getUserMedia
		} as unknown as MediaDevices);

		await render(CameraCaptureModal, {
			open: true,
			onClose: vi.fn(),
			onCapture: vi.fn()
		});

		const alertEl = page.getByRole('alert');
		await expect.element(alertEl).toHaveTextContent('Camera permission denied');
		await expect.poll(() => announcer.assertiveMessage).toBe('Camera permission denied');
		vi.restoreAllMocks();
	});
});
