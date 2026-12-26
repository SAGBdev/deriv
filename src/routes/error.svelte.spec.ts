import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '#lib/styles/index.css';

const mockPageState = vi.hoisted((): { status: number; error: { message: string } | null } => ({
	status: 404,
	error: { message: 'Not Found' }
}));

vi.mock('$app/state', () => ({
	page: mockPageState
}));

import ErrorPage from './+error.svelte';

describe('+error.svelte', () => {
	beforeEach(() => {
		mockPageState.status = 404;
		mockPageState.error = { message: 'Not Found' };
	});

	it('renders the 404 state with brand mark, heading, and links to Canvas Mode and Quick OCR', async () => {
		await page.viewport(1280, 800);
		await render(ErrorPage);

		await expect.element(page.getByLabelText('Deriv logo')).toBeVisible();
		await expect.element(page.getByText('HTTP 404')).toBeVisible();
		await expect
			.element(page.getByRole('heading', { level: 1, name: 'Page not found' }))
			.toBeVisible();
		expect(document.querySelectorAll('h1')).toHaveLength(1);

		const canvasLink = page.getByRole('link', { name: 'Canvas Mode' });
		const quickOcrLink = page.getByRole('link', { name: 'Quick OCR' });
		await expect.element(canvasLink).toBeVisible();
		await expect.element(canvasLink).toHaveAttribute('href', '/');
		await expect.element(quickOcrLink).toBeVisible();
		await expect.element(quickOcrLink).toHaveAttribute('href', '/simple');

		// Verify mobile viewport has comfortable touch targets and zero horizontal overflow
		await page.viewport(390, 844);
		expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
		expect(canvasLink.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
		expect(quickOcrLink.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
	});

	it('renders non-404 status and custom error message', async () => {
		mockPageState.status = 500;
		mockPageState.error = { message: 'Failed to load view.' };

		await page.viewport(1280, 800);
		await render(ErrorPage);

		await expect.element(page.getByText('HTTP 500')).toBeVisible();
		await expect
			.element(page.getByRole('heading', { level: 1, name: 'Something went wrong' }))
			.toBeVisible();
		await expect.element(page.getByText('Failed to load view.')).toBeVisible();
	});
});
