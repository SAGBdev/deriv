import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Page from './+page.svelte';

describe('+page.svelte', () => {
	it('renders the Deriv toolbar, mode toggle, and provider selector', async () => {
		await render(Page);

		await expect.element(page.getByText('Deriv')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Write' })).toHaveClass('active');
		await expect
			.element(page.getByRole('combobox', { name: 'OCR provider' }))
			.toHaveValue('onnx-worker');

		await page.getByRole('button', { name: 'Erase' }).click();
		await expect.element(page.getByRole('button', { name: 'Erase' })).toHaveClass('active');
		await expect.element(page.getByText(/Drag over strokes to erase/)).toBeInTheDocument();

		await page.getByRole('button', { name: 'L', exact: true }).click();
		await expect.element(page.getByRole('button', { name: 'Write' })).toHaveClass('active');

		await page.getByRole('button', { name: 'Capture' }).click();
		await expect.element(page.getByRole('button', { name: 'Capture' })).toHaveClass('active');
		await expect
			.element(page.getByText(/Drag a box around your derivation to capture/))
			.toBeInTheDocument();

		await page.getByRole('button', { name: 'OCR settings' }).click();
		await expect.element(page.getByText('In-Browser ONNX Model')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Flush cached models' }).click();
		await expect.element(page.getByRole('status')).toBeInTheDocument();
	});
});
