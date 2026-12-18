import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '#lib/styles/tokens.css';
import LandingPage from './+page.svelte';

describe('landing +page.svelte', () => {
	it('renders the left rail, breathing centered hero, bento grid, and primary CTA to /app', async () => {
		await page.viewport(1440, 900);
		await render(LandingPage);

		const main = page.getByRole('main');
		await expect.element(main).toBeVisible();

		const heading = page.getByRole('heading', { level: 1 });
		await expect.element(heading).toBeVisible();

		const cta = main.getByRole('link', { name: /open scratchpad/i });
		await expect.element(cta).toBeVisible();
		await expect.element(cta).toHaveAttribute('href', '/app');

		const simpleCta = main.getByRole('link', { name: /simplified mode/i });
		await expect.element(simpleCta).toBeVisible();
		await expect.element(simpleCta).toHaveAttribute('href', '/simple');

		const spotlightNav = page.getByRole('navigation', { name: /feature spotlight/i });
		await expect.element(spotlightNav).toBeVisible();

		await expect
			.element(page.getByRole('navigation', { name: /page outline/i }))
			.not.toBeInTheDocument();
	});

	it('spotlights the matching bento tile when selecting a feature from the left rail', async () => {
		await page.viewport(1440, 900);
		const { container } = await render(LandingPage);

		const chainsBtn = page.getByRole('button', { name: /derivation chains/i });
		await chainsBtn.click();
		await expect.element(chainsBtn).toHaveAttribute('aria-pressed', 'true');

		const chainSlot = container.querySelector('#feature-chains') as HTMLElement;
		const captureSlot = container.querySelector('#feature-capture') as HTMLElement;
		expect(chainSlot.classList.contains('highlighted')).toBe(true);
		expect(captureSlot.classList.contains('dimmed')).toBe(false);
		expect(container.querySelectorAll('.dimmed').length).toBe(0);

		// No tile is dimmed; all tiles remain at full opacity while active tile gets crisp emphasis
		for (const id of [
			'#feature-capture',
			'#feature-chains',
			'#feature-engines',
			'#feature-simple',
			'#feature-controls'
		]) {
			const el = container.querySelector(id) as HTMLElement;
			expect(getComputedStyle(el).opacity).toBe('1');
		}
		const highlightedCard = chainSlot.firstElementChild as HTMLElement;
		expect(getComputedStyle(highlightedCard).boxShadow).not.toBe('none');

		// Clicking again clears the pinned spotlight
		await chainsBtn.click();
		await expect.element(chainsBtn).toHaveAttribute('aria-pressed', 'false');
		(chainsBtn.element() as HTMLElement).blur();
		chainsBtn.element().dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
		await expect.poll(() => chainSlot.classList.contains('highlighted')).toBe(false);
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

	it('cycles theme preference from the left rail', async () => {
		await page.viewport(1440, 900);
		await render(LandingPage);

		const themeBtn = page.getByRole('button', { name: /theme — click to switch/i });
		await themeBtn.click();
		await expect.element(themeBtn).toHaveAttribute('aria-label', 'Dark Theme — click to switch');
	});

	it('uses semantic landmarks/figures instead of aria-label on generic divs', async () => {
		await page.viewport(1440, 900);
		const { container } = await render(LandingPage);

		await expect.element(page.getByRole('region', { name: 'Deriv features' })).toBeVisible();
		await expect
			.element(page.getByRole('figure', { name: 'Simplified Mode mobile conversation preview' }))
			.toBeVisible();
		expect(container.querySelectorAll('div[aria-label]:not([role])').length).toBe(0);
	});

	it('supports roving tabindex, arrow-key navigation, and focusable scrollable math on landing widgets', async () => {
		await page.viewport(1440, 900);
		await render(LandingPage);

		// CanvasDemo tabs: roving tabindex + ArrowRight / End / Home
		const integralTab = page.getByRole('tab', { name: /integral/i });
		const quadraticTab = page.getByRole('tab', { name: /quadratic/i });
		const chainRuleTab = page.getByRole('tab', { name: /chain rule/i });
		await expect.element(integralTab).toHaveAttribute('tabindex', '0');
		await expect.element(quadraticTab).toHaveAttribute('tabindex', '-1');

		(integralTab.element() as HTMLElement).focus();
		integralTab
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		await expect.element(quadraticTab).toHaveAttribute('aria-selected', 'true');
		await expect.element(quadraticTab).toHaveAttribute('tabindex', '0');
		expect(document.activeElement).toBe(quadraticTab.element());

		quadraticTab
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
		await expect.element(chainRuleTab).toHaveAttribute('aria-selected', 'true');
		expect(document.activeElement).toBe(chainRuleTab.element());

		// ChainPreview horizontal radiogroup
		const alignedRadio = page.getByRole('radio', { name: 'aligned' });
		const gatherRadio = page.getByRole('radio', { name: 'gather' });
		const markdownRadio = page.getByRole('radio', { name: 'markdown' });
		await expect.element(alignedRadio).toHaveAttribute('tabindex', '0');
		await expect.element(gatherRadio).toHaveAttribute('tabindex', '-1');

		(alignedRadio.element() as HTMLElement).focus();
		alignedRadio
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		await expect.element(gatherRadio).toHaveAttribute('aria-checked', 'true');
		await expect.element(gatherRadio).toHaveAttribute('tabindex', '0');
		expect(document.activeElement).toBe(gatherRadio.element());

		gatherRadio
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		await expect.element(markdownRadio).toHaveAttribute('aria-checked', 'true');
		expect(document.activeElement).toBe(markdownRadio.element());

		// EnginePreview vertical radiogroup
		const onnxRadio = page.getByRole('radio', { name: /in-browser onnx/i });
		const ollamaRadio = page.getByRole('radio', { name: /local ollama/i });
		const byokRadio = page.getByRole('radio', { name: /byok/i });
		await expect.element(onnxRadio).toHaveAttribute('tabindex', '0');
		await expect.element(ollamaRadio).toHaveAttribute('tabindex', '-1');

		(onnxRadio.element() as HTMLElement).focus();
		onnxRadio
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
		await expect.element(ollamaRadio).toHaveAttribute('aria-checked', 'true');
		expect(document.activeElement).toBe(ollamaRadio.element());

		ollamaRadio
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
		await expect.element(onnxRadio).toHaveAttribute('aria-checked', 'true');
		expect(document.activeElement).toBe(onnxRadio.element());

		onnxRadio.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
		await expect.element(byokRadio).toHaveAttribute('aria-checked', 'true');
		expect(document.activeElement).toBe(byokRadio.element());

		// ScrollableMath regions are keyboard-focusable
		await expect
			.element(page.getByRole('region', { name: 'Rendered KaTeX preview' }))
			.toHaveAttribute('tabindex', '0');
		await expect
			.element(page.getByRole('region', { name: 'Step 1 formula' }))
			.toHaveAttribute('tabindex', '0');
		await expect
			.element(page.getByRole('region', { name: 'Combined LaTeX export snippet' }))
			.toHaveAttribute('tabindex', '0');
	});
});
