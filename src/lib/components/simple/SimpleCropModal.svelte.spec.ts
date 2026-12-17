import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { OcrModelOption } from '#lib/ocr/types.ts';
import type { StagedImage } from '#lib/simple/types.ts';
import '#lib/styles/tokens.css';
import SimpleCropModal from './SimpleCropModal.svelte';

async function createStagedImage(width = 320, height = 180): Promise<StagedImage> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = '#222222';
	ctx.fillRect(20, 20, width - 40, height - 40);
	const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
	return {
		blob,
		objectUrl: URL.createObjectURL(blob),
		width,
		height,
		name: 'equation.png'
	};
}

const MODEL_OPTIONS: OcrModelOption[] = [
	{
		value: 'onnx-worker:pix2text-mfr-1.5',
		label: 'Pix2Text MFR 1.5',
		group: 'onnx',
		selection: { providerId: 'onnx-worker', onnxPresetId: 'pix2text-mfr-1.5' }
	},
	{
		value: 'mock',
		label: 'Mock OCR',
		group: 'providers',
		selection: { providerId: 'mock' }
	}
];

describe('SimpleCropModal.svelte', () => {
	it('defaults to full image, toggles CTA on region drag, and resets to full image', async () => {
		await page.viewport(800, 720);
		const staged = await createStagedImage(320, 180);
		const onCancel = vi.fn();
		const onConfirm = vi.fn();

		try {
			await render(SimpleCropModal, {
				staged,
				activeModelValue: 'mock',
				modelOptions: MODEL_OPTIONS,
				onCancel,
				onConfirm
			});

			const fullBtn = page.getByRole('button', { name: 'Recognize full image' });
			await expect.element(fullBtn).toBeVisible();

			// Wait for image surface to have non-zero layout dimensions
			const surface = document.querySelector('.crop-surface') as HTMLDivElement;
			await expect.poll(() => surface.getBoundingClientRect().width).toBeGreaterThan(50);

			const rect = surface.getBoundingClientRect();
			const startX = rect.left + rect.width * 0.2;
			const startY = rect.top + rect.height * 0.2;
			const endX = rect.left + rect.width * 0.7;
			const endY = rect.top + rect.height * 0.75;

			surface.dispatchEvent(
				new PointerEvent('pointerdown', {
					clientX: startX,
					clientY: startY,
					button: 0,
					pointerId: 1,
					bubbles: true
				})
			);
			surface.dispatchEvent(
				new PointerEvent('pointermove', {
					clientX: endX,
					clientY: endY,
					button: 0,
					pointerId: 1,
					bubbles: true
				})
			);
			surface.dispatchEvent(
				new PointerEvent('pointerup', {
					clientX: endX,
					clientY: endY,
					button: 0,
					pointerId: 1,
					bubbles: true
				})
			);

			const selectionBtn = page.getByRole('button', { name: 'Recognize selection' });
			await expect.element(selectionBtn).toBeVisible();

			const resetBtn = page.getByRole('button', { name: 'Full image' });
			await expect.element(resetBtn).toBeVisible();

			// Reset back to full image
			await resetBtn.click();
			await expect
				.element(page.getByRole('button', { name: 'Recognize full image' }))
				.toBeVisible();

			// Confirm sends null crop (full image) and selected model
			await page.getByRole('button', { name: 'Recognize full image' }).click();
			expect(onConfirm).toHaveBeenCalledOnce();
			expect(onConfirm).toHaveBeenCalledWith(null, { providerId: 'mock' });
		} finally {
			URL.revokeObjectURL(staged.objectUrl);
		}
	});
});
