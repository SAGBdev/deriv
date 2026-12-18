import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
import { resetSharedOcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
import '#lib/styles/tokens.css';
import SimplePage from './+page.svelte';

async function pasteTestImage(width = 320, height = 180, name = 'formula.png') {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = '#111111';
	ctx.fillRect(12, 12, width - 24, height - 24);
	const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
	const file = new File([blob], name, { type: 'image/png' });
	const dt = new DataTransfer();
	dt.items.add(file);
	window.dispatchEvent(
		new ClipboardEvent('paste', {
			clipboardData: dt,
			bubbles: true,
			cancelable: true
		})
	);
}

describe('simple +page.svelte', () => {
	beforeEach(() => {
		localStorage.clear();
		resetAnnouncer();
		resetSharedOcrSettingsStore();
	});

	it('completes end-to-end flow: paste -> preview -> recognize -> KaTeX -> edit/copy/rerun/clear', async () => {
		await page.viewport(390, 844);
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText },
			configurable: true
		});

		await render(LiveAnnouncer);
		const { container } = await render(SimplePage);

		// Header has Canvas link, settings pill, theme button, and no Clear button while empty
		const canvasLink = page.getByRole('link', { name: /open infinite canvas/i });
		await expect.element(canvasLink).toHaveAttribute('href', '/app');
		await expect
			.element(page.getByRole('button', { name: 'Clear conversation' }))
			.not.toBeInTheDocument();

		// Switch active model to Mock OCR via header OCR settings modal
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('mock');
		await page.getByRole('button', { name: 'Close settings' }).click();
		await expect
			.element(page.getByRole('button', { name: 'OCR settings: Mock OCR' }))
			.toBeVisible();

		// Paste image -> opens Quick Preview & Crop modal
		await pasteTestImage(320, 180);
		const recognizeBtn = page.getByRole('button', { name: 'Recognize full image' });
		await expect.element(recognizeBtn).toBeVisible();

		// Send full image -> Mock OCR completes and renders KaTeX
		await recognizeBtn.click();
		await expect.poll(() => container.querySelector('.math-preview .katex')).not.toBeNull();

		// Copy $$...$$ formats with formatForLlm
		await page.getByRole('button', { name: /Copy \$\$…\$\$/ }).click();
		expect(writeText).toHaveBeenCalledWith(expect.stringContaining('$$'));
		expect(writeText).toHaveBeenCalledWith(expect.stringContaining('\\int'));

		// Edit LaTeX inline and verify live KaTeX preview updates
		const editBtn = page.getByRole('button', { name: 'Edit' });
		await editBtn.click();
		const textarea = page.getByRole('textbox', { name: 'LaTeX source' });
		await expect.element(textarea).toBeVisible();
		await textarea.fill('E = mc^2');

		// Copy raw copies edited LaTeX
		await page.getByRole('button', { name: 'Copy raw' }).click();
		expect(writeText).toHaveBeenLastCalledWith('E = mc^2');

		// Rerun restores Mock OCR output
		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		await expect.poll(() => (textarea.element() as HTMLTextAreaElement).value).toContain('\\int');

		// Clear button is now visible and clears the conversation
		const clearBtn = page.getByRole('button', { name: 'Clear conversation' });
		await expect.element(clearBtn).toBeVisible();
		await clearBtn.click();
		await expect
			.element(page.getByRole('heading', { level: 1, name: 'Quick math OCR' }))
			.toBeVisible();
		await expect.element(clearBtn).not.toBeInTheDocument();
	});

	it('opens OCR settings modal and cycles theme preference', async () => {
		await page.viewport(390, 844);
		await render(SimplePage);

		const themeBtn = page.getByRole('button', { name: 'Theme: System' });
		await themeBtn.click();
		await expect.element(page.getByRole('button', { name: 'Theme: Dark' })).toBeVisible();
		expect(document.documentElement.dataset.theme).toBe('dark');

		const settingsBtn = page.getByRole('button', { name: /^OCR settings:/ });
		await settingsBtn.click();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.toBeVisible();
		await page.getByRole('button', { name: 'Close settings' }).click();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.not.toBeInTheDocument();
	});

	it('loads a bundled sample math image from the empty state into preview', async () => {
		await page.viewport(390, 844);
		const { container } = await render(SimplePage);

		await expect.element(page.getByRole('region', { name: 'Sample math images' })).toBeVisible();
		expect(container.querySelectorAll('div[aria-label]:not([role])').length).toBe(0);

		const sampleBtn = page.getByRole('button', { name: /Try sample: Gaussian integral/i });
		await expect.element(sampleBtn).toBeVisible();
		await sampleBtn.click();

		await expect.element(page.getByRole('button', { name: 'Recognize full image' })).toBeVisible();
	});
});
