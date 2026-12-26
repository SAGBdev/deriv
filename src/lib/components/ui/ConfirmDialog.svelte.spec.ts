import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import ConfirmDialog from './ConfirmDialog.svelte';

describe('ConfirmDialog', () => {
	it('focuses the Cancel button on open and restores focus to opener on close', async () => {
		const opener = document.createElement('button');
		opener.type = 'button';
		opener.textContent = 'Clear';
		document.body.appendChild(opener);
		opener.focus();

		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		const rendered = await render(ConfirmDialog, {
			open: true,
			title: 'Clear canvas?',
			description: 'This removes all strokes.',
			confirmLabel: 'Clear canvas',
			onConfirm,
			onCancel
		});

		const dialog = page.getByRole('dialog', { name: 'Clear canvas?' });
		await expect.element(dialog).toBeVisible();
		expect(document.activeElement?.hasAttribute('data-cancel-dialog')).toBe(true);
		expect(document.activeElement?.hasAttribute('data-confirm-clear')).toBe(false);

		await rendered.rerender({
			open: false,
			title: 'Clear canvas?',
			description: 'This removes all strokes.',
			confirmLabel: 'Clear canvas',
			onConfirm,
			onCancel
		});

		expect(document.activeElement).toBe(opener);
		opener.remove();
	});

	it('generates unique aria-labelledby and aria-describedby IDs across multiple instances', async () => {
		await render(ConfirmDialog, {
			open: true,
			title: 'First dialog',
			description: 'First description',
			confirmLabel: 'Confirm first',
			onConfirm: vi.fn(),
			onCancel: vi.fn()
		});

		await render(ConfirmDialog, {
			open: true,
			title: 'Second dialog',
			description: 'Second description',
			confirmLabel: 'Confirm second',
			onConfirm: vi.fn(),
			onCancel: vi.fn()
		});

		const dialogs = Array.from(document.querySelectorAll('dialog.confirm-dialog'));
		expect(dialogs.length).toBe(2);

		const titleIds = dialogs.map((d) => d.getAttribute('aria-labelledby'));
		const descIds = dialogs.map((d) => d.getAttribute('aria-describedby'));

		expect(titleIds[0]).toBeTruthy();
		expect(titleIds[1]).toBeTruthy();
		expect(titleIds[0]).not.toBe(titleIds[1]);
		expect(descIds[0]).toBeTruthy();
		expect(descIds[1]).toBeTruthy();
		expect(descIds[0]).not.toBe(descIds[1]);
	});

	it('focuses fallbackFocus when the opener is disabled on close', async () => {
		const opener = document.createElement('button');
		opener.type = 'button';
		opener.textContent = 'Clear';
		const fallback = document.createElement('button');
		fallback.type = 'button';
		fallback.textContent = 'Canvas fallback';
		document.body.append(opener, fallback);
		opener.focus();

		try {
			const rendered = await render(ConfirmDialog, {
				open: true,
				title: 'Clear canvas?',
				description: 'This removes all strokes.',
				confirmLabel: 'Clear canvas',
				fallbackFocus: fallback,
				onConfirm: vi.fn(),
				onCancel: vi.fn()
			});

			await expect.element(page.getByRole('dialog', { name: 'Clear canvas?' })).toBeVisible();

			opener.disabled = true;
			await rendered.rerender({
				open: false,
				title: 'Clear canvas?',
				description: 'This removes all strokes.',
				confirmLabel: 'Clear canvas',
				fallbackFocus: fallback,
				onConfirm: vi.fn(),
				onCancel: vi.fn()
			});

			await expect.poll(() => document.activeElement).toBe(fallback);
		} finally {
			opener.remove();
			fallback.remove();
		}
	});

	it('focuses fallbackFocus when the opener is removed on close', async () => {
		const opener = document.createElement('button');
		opener.type = 'button';
		opener.textContent = 'Clear all data';
		const fallback = document.createElement('button');
		fallback.type = 'button';
		fallback.textContent = 'Canvas fallback';
		document.body.append(opener, fallback);
		opener.focus();

		try {
			const rendered = await render(ConfirmDialog, {
				open: true,
				title: 'Clear all browser data?',
				description: 'This removes all saved data.',
				confirmLabel: 'Clear all data',
				fallbackFocus: [fallback],
				onConfirm: vi.fn(),
				onCancel: vi.fn()
			});

			await expect
				.element(page.getByRole('dialog', { name: 'Clear all browser data?' }))
				.toBeVisible();

			opener.remove();
			await rendered.rerender({
				open: false,
				title: 'Clear all browser data?',
				description: 'This removes all saved data.',
				confirmLabel: 'Clear all data',
				fallbackFocus: [fallback],
				onConfirm: vi.fn(),
				onCancel: vi.fn()
			});

			await expect.poll(() => document.activeElement).toBe(fallback);
		} finally {
			opener.remove();
			fallback.remove();
		}
	});

	it('still restores focus to an active opener on cancel when fallbackFocus is provided', async () => {
		const opener = document.createElement('button');
		opener.type = 'button';
		opener.textContent = 'Clear';
		const fallback = document.createElement('button');
		fallback.type = 'button';
		fallback.textContent = 'Canvas fallback';
		document.body.append(opener, fallback);
		opener.focus();

		try {
			const onCancel = vi.fn();
			const rendered = await render(ConfirmDialog, {
				open: true,
				title: 'Clear canvas?',
				description: 'This removes all strokes.',
				confirmLabel: 'Clear canvas',
				fallbackFocus: fallback,
				onConfirm: vi.fn(),
				onCancel
			});

			const dialog = page.getByRole('dialog', { name: 'Clear canvas?' });
			await expect.element(dialog).toBeVisible();
			await dialog.getByRole('button', { name: /Cancel/i }).click();
			expect(onCancel).toHaveBeenCalledTimes(1);

			await rendered.rerender({
				open: false,
				title: 'Clear canvas?',
				description: 'This removes all strokes.',
				confirmLabel: 'Clear canvas',
				fallbackFocus: fallback,
				onConfirm: vi.fn(),
				onCancel
			});

			await expect.poll(() => document.activeElement).toBe(opener);
		} finally {
			opener.remove();
			fallback.remove();
		}
	});
});
