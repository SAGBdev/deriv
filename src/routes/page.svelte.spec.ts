import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '#lib/styles/tokens.css';
import LandingPage from './+page.svelte';

describe('landing +page.svelte', () => {
	it('renders the landing headline and primary link to /app', async () => {
		await page.viewport(1280, 800);
		await render(LandingPage);

		const main = page.getByRole('main');
		await expect.element(main).toBeVisible();

		const heading = page.getByRole('heading', { level: 1 });
		await expect.element(heading).toBeVisible();

		const cta = page.getByRole('link', { name: /open canvas/i });
		await expect.element(cta).toBeVisible();
		await expect.element(cta).toHaveAttribute('href', '/app');
	});
});
