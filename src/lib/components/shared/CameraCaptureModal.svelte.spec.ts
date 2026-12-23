import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import '#lib/styles/tokens.css';
import '#lib/styles/primitives.css';
import CameraCaptureModal from './CameraCaptureModal.svelte';

function isOpaqueBackground(color: string): boolean {
	if (!color || color === 'transparent') return false;
	const rgba = color.match(/^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*([\d.]+)\s*\)$/);
	if (rgba) return Number(rgba[1]) > 0.99;
	return true;
}

describe('CameraCaptureModal', () => {
	beforeEach(() => {
		resetAnnouncer();
	});

	it('renders native dialog when open, traps initial focus, excludes proxy file input from tab order, and restores focus on close', async () => {
		const opener = document.createElement('button');
		opener.type = 'button';
		opener.textContent = 'Open camera';
		document.body.appendChild(opener);
		opener.focus();
		const onClose = vi.fn();
		const onCapture = vi.fn();

		const rendered = await render(CameraCaptureModal, {
			open: true,
			onClose,
			onCapture
		});

		const dialog = page.getByRole('dialog', { name: 'Capture formula photo' });
		await expect.element(dialog).toBeVisible();
		const dialogEl = dialog.element();
		expect(dialogEl.tagName).toBe('DIALOG');
		expect((dialogEl as HTMLDialogElement).open).toBe(true);
		expect(dialogEl.contains(document.activeElement)).toBe(true);

		const fileInput = dialogEl.querySelector<HTMLInputElement>(
			'input[type="file"][capture="environment"]'
		);
		expect(fileInput).not.toBeNull();
		expect(fileInput?.getAttribute('tabindex')).toBe('-1');
		expect(fileInput?.getAttribute('aria-hidden')).toBe('true');

		await page.getByRole('button', { name: 'Close camera' }).click();
		expect(onClose).toHaveBeenCalledTimes(1);

		await rendered.rerender({ open: false, onClose, onCapture });
		expect(document.activeElement).toBe(opener);

		opener.remove();
	});

	it('computes opaque dialog and secondary button backgrounds in both light and dark themes', async () => {
		const previousTheme = document.documentElement.dataset.theme;
		const onClose = vi.fn();
		const onCapture = vi.fn();

		try {
			await render(CameraCaptureModal, {
				open: true,
				onClose,
				onCapture
			});

			for (const theme of ['light', 'dark'] as const) {
				document.documentElement.dataset.theme = theme;
				const dialogEl = page.getByRole('dialog', { name: 'Capture formula photo' }).element();
				const secondaryBtn = page.getByRole('button', { name: 'Native Camera' }).element();

				const dialogBg = getComputedStyle(dialogEl).backgroundColor;
				const btnBg = getComputedStyle(secondaryBtn).backgroundColor;

				expect(isOpaqueBackground(dialogBg), `${theme} dialog bg: ${dialogBg}`).toBe(true);
				expect(isOpaqueBackground(btnBg), `${theme} secondary-btn bg: ${btnBg}`).toBe(true);
			}
		} finally {
			if (previousTheme === undefined) {
				delete document.documentElement.dataset.theme;
			} else {
				document.documentElement.dataset.theme = previousTheme;
			}
		}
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
