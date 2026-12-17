import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '#lib/styles/tokens.css';
import LandingPage from './+page.svelte';

describe('landing +page.svelte', () => {
	it('renders the bento dashboard, top bar, headline, and primary CTA to /app', async () => {
		await page.viewport(1440, 900);
		await render(LandingPage);

		const main = page.getByRole('main');
		await expect.element(main).toBeVisible();

		const heading = page.getByRole('heading', { level: 1 });
		await expect.element(heading).toBeVisible();

		const cta = main.getByRole('link', { name: /open canvas/i });
		await expect.element(cta).toBeVisible();
		await expect.element(cta).toHaveAttribute('href', '/app');

		await expect
			.element(page.getByRole('navigation', { name: /page outline/i }))
			.not.toBeInTheDocument();
	});

	it('switches interactive handwritten demo tabs, chain export formats, and OCR engines', async () => {
		await page.viewport(1440, 900);
		const { container } = await render(LandingPage);

		const quadraticTab = page.getByRole('tab', { name: /quadratic/i });
		await quadraticTab.click();
		await expect.element(quadraticTab).toHaveAttribute('aria-selected', 'true');
		await expect
			.element(page.getByRole('code').filter({ hasText: /\\sqrt\{b\^2 - 4ac\}/ }))
			.toBeVisible();
		expect(container.querySelector('[role="tabpanel"] .katex')).not.toBeNull();

		const gatherRadio = page.getByRole('radio', { name: 'gather' });
		await gatherRadio.click();
		await expect.element(gatherRadio).toHaveAttribute('aria-checked', 'true');
		await expect.element(page.getByText(/\\begin\{gather\}/)).toBeVisible();
		expect(container.querySelector('.chain-tile .katex')).not.toBeNull();

		const ollamaRadio = page.getByRole('radio', { name: /local ollama/i });
		await ollamaRadio.click();
		await expect.element(ollamaRadio).toHaveAttribute('aria-checked', 'true');
		await expect.element(page.getByText(/localhost:11434/i)).toBeVisible();

		// Derivation connector label "differentiate" must be exposed (not inside aria-hidden)
		const diffLabel = page.getByText('differentiate', { exact: true });
		await expect.element(diffLabel).toBeVisible();
		expect(diffLabel.element().closest('[aria-hidden="true"]')).toBeNull();
	});

	it('cycles theme preference from the top bar', async () => {
		await page.viewport(1440, 900);
		await render(LandingPage);

		const themeBtn = page.getByRole('button', { name: /theme:/i });
		await themeBtn.click();
		await expect
			.element(themeBtn)
			.toHaveAttribute('aria-label', 'Theme: Dark. Click to switch theme.');
	});
});
