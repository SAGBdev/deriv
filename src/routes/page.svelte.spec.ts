import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '#lib/styles/tokens.css';
import LandingPage from './+page.svelte';

describe('landing +page.svelte', () => {
	it('renders the shared sidebar outline, headline, and primary links to /app', async () => {
		await page.viewport(1280, 800);
		await render(LandingPage);

		const main = page.getByRole('main');
		await expect.element(main).toBeVisible();

		const heading = page.getByRole('heading', { level: 1 });
		await expect.element(heading).toBeVisible();

		const outlineNav = page.getByRole('navigation', { name: /page outline/i });
		await expect.element(outlineNav).toBeVisible();
		await expect.element(outlineNav.getByRole('link', { name: /overview/i })).toBeVisible();
		await expect.element(outlineNav.getByRole('link', { name: /how it works/i })).toBeVisible();
		await expect.element(outlineNav.getByRole('link', { name: /ocr engines/i })).toBeVisible();
		await expect.element(outlineNav.getByRole('link', { name: /chains & export/i })).toBeVisible();
		await expect.element(outlineNav.getByRole('link', { name: /privacy/i })).toBeVisible();

		const cta = main.getByRole('link', { name: /open canvas/i }).first();
		await expect.element(cta).toBeVisible();
		await expect.element(cta).toHaveAttribute('href', '/app');
	});

	it('switches interactive handwritten demo tabs and chain export formats', async () => {
		await page.viewport(1280, 800);
		await render(LandingPage);

		const quadraticTab = page.getByRole('tab', { name: /quadratic/i });
		await quadraticTab.click();
		await expect.element(quadraticTab).toHaveAttribute('aria-selected', 'true');
		await expect
			.element(page.getByRole('code').filter({ hasText: /\\sqrt\{b\^2 - 4ac\}/ }))
			.toBeVisible();

		const gatherRadio = page.getByRole('radio', { name: 'gather' });
		await gatherRadio.click();
		await expect.element(gatherRadio).toHaveAttribute('aria-checked', 'true');
		await expect.element(page.getByText(/\\begin\{gather\}/)).toBeVisible();
	});

	it('toggles sidebar collapse and cycles theme preference', async () => {
		await page.viewport(1280, 800);
		await render(LandingPage);

		const collapseBtn = page.getByRole('button', { name: /collapse sidebar/i });
		await collapseBtn.click();
		await expect.element(page.getByRole('button', { name: /expand sidebar/i })).toBeVisible();

		const themeBtn = page.getByRole('button', { name: /theme:/i });
		await themeBtn.click();
		await expect
			.element(themeBtn)
			.toHaveAttribute('aria-label', 'Theme: Dark. Click to switch theme.');
	});
});
