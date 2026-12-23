import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '#lib/styles/index.css';
import { DRAFT_CAPTURE_STEP_PX } from '#lib/workspace/canvas-draft-capture.ts';
import DraftCaptureControls from './DraftCaptureControls.svelte';

describe('DraftCaptureControls', () => {
	it('displays full-word resize labels matching the start of each accessible name and invokes callbacks', async () => {
		await page.viewport(1280, 800);
		const onNudge = vi.fn();
		const onResize = vi.fn();
		const onCommit = vi.fn();
		const onCancel = vi.fn();

		await render(DraftCaptureControls, {
			rect: { x: 200, y: 150, width: 240, height: 120 },
			camera: { x: 0, y: 0, zoom: 1 },
			viewportWidth: 1280,
			viewportHeight: 800,
			onNudge,
			onResize,
			onCommit,
			onCancel
		});

		const resizeCases = [
			{ text: 'Narrower', name: 'Narrower capture box', args: [-DRAFT_CAPTURE_STEP_PX, 0] },
			{ text: 'Wider', name: 'Wider capture box', args: [DRAFT_CAPTURE_STEP_PX, 0] },
			{ text: 'Shorter', name: 'Shorter capture box', args: [0, -DRAFT_CAPTURE_STEP_PX] },
			{ text: 'Taller', name: 'Taller capture box', args: [0, DRAFT_CAPTURE_STEP_PX] }
		] as const;

		for (const { text, name, args } of resizeCases) {
			const btn = page.getByRole('button', { name });
			await expect.element(btn).toBeVisible();
			const el = btn.element();
			const visibleText = el.textContent?.trim() ?? '';
			expect(visibleText).toBe(text);
			expect(
				el.getAttribute('aria-label')?.toLowerCase().startsWith(visibleText.toLowerCase())
			).toBe(true);
			const rect = el.getBoundingClientRect();
			expect(rect.width).toBeGreaterThanOrEqual(24);
			expect(rect.height).toBeGreaterThanOrEqual(24);
			await btn.click();
			expect(onResize).toHaveBeenLastCalledWith(args[0], args[1]);
		}

		// Every button with visible text must satisfy WCAG 2.5.3 Label in Name
		const panel = page.getByRole('group', { name: 'Draft capture box controls' }).element();
		for (const btn of panel.querySelectorAll('button')) {
			const visibleText = btn.textContent?.trim() ?? '';
			if (!visibleText) continue;
			const ariaLabel = btn.getAttribute('aria-label') ?? '';
			expect(ariaLabel.toLowerCase()).toContain(visibleText.toLowerCase());
		}

		await page.getByRole('button', { name: 'Run OCR on capture box' }).click();
		expect(onCommit).toHaveBeenCalledTimes(1);

		await page.getByRole('button', { name: 'Cancel draft capture box' }).click();
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('wraps cleanly within narrow viewports without overflowing horizontally', async () => {
		await page.viewport(360, 640);
		await render(DraftCaptureControls, {
			rect: { x: 80, y: 100, width: 200, height: 100 },
			camera: { x: 0, y: 0, zoom: 1 },
			viewportWidth: 360,
			viewportHeight: 640,
			onNudge: vi.fn(),
			onResize: vi.fn(),
			onCommit: vi.fn(),
			onCancel: vi.fn()
		});

		const panel = page.getByRole('group', { name: 'Draft capture box controls' });
		await expect.element(panel).toBeVisible();
		const panelRect = panel.element().getBoundingClientRect();
		expect(panelRect.width).toBeLessThanOrEqual(360);
	});
});
