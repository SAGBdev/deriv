import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
import type { OcrModelOption } from '#lib/ocr/types.ts';
import type { NormalizedRect, StagedImage } from '#lib/simple/types.ts';
import '#lib/styles/index.css';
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
		height
	};
}

const MODEL_OPTIONS: OcrModelOption[] = [
	{
		value: 'onnx-worker:pix2text-mfr-1.5',
		label: 'Pix2Text MFR 1.5',
		group: 'onnx'
	},
	{
		value: 'ollama',
		label: 'Ollama',
		group: 'providers'
	}
];

describe('SimpleCropModal.svelte', () => {
	beforeEach(() => {
		resetAnnouncer();
	});

	it('defaults to full image, toggles CTA on region drag, and resets to full image', async () => {
		await page.viewport(800, 720);
		const staged = await createStagedImage(320, 180);
		const onCancel = vi.fn();
		const onConfirm = vi.fn();

		try {
			await render(SimpleCropModal, {
				staged,
				activeModelValue: 'ollama',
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

			// Reset back to full image and verify focus transfers to Select crop region button
			await resetBtn.click();
			const selectRegionBtn = page.getByRole('button', { name: 'Select crop region' });
			await expect.element(selectRegionBtn).toBeVisible();
			await expect.poll(() => document.activeElement).toBe(selectRegionBtn.element());
			await expect
				.element(page.getByRole('button', { name: 'Recognize full image' }))
				.toBeVisible();

			// Confirm sends null crop (full image) and selected model
			await page.getByRole('button', { name: 'Recognize full image' }).click();
			expect(onConfirm).toHaveBeenCalledOnce();
			expect(onConfirm).toHaveBeenCalledWith(null, { providerId: 'ollama' });
		} finally {
			URL.revokeObjectURL(staged.objectUrl);
		}
	});

	it('supports keyboard-only crop initialization, moving, corner resizing, and LiveAnnouncer announcements', async () => {
		await page.viewport(800, 720);
		const staged = await createStagedImage(320, 180);
		const onCancel = vi.fn();
		const onConfirm = vi.fn();

		try {
			await render(LiveAnnouncer);
			await render(SimpleCropModal, {
				staged,
				activeModelValue: 'ollama',
				modelOptions: MODEL_OPTIONS,
				onCancel,
				onConfirm
			});

			// .crop-surface should not trap assistive tech in application mode
			const surface = document.querySelector('.crop-surface') as HTMLDivElement;
			expect(surface.getAttribute('role')).not.toBe('application');

			// Initialize crop via single-click / keyboard button
			const selectBtn = page.getByRole('button', { name: 'Select crop region' });
			await expect.element(selectBtn).toBeVisible();
			await selectBtn.click();

			const cropBox = document.querySelector('.crop-box') as HTMLDivElement;
			expect(cropBox).not.toBeNull();
			await expect.poll(() => document.activeElement).toBe(cropBox);
			expect(announcer.politeMessage).toContain('left 10%, top 10%, width 80%, height 80%');

			// Move box with ArrowRight (+1% x) and Shift+ArrowDown (+5% y)
			cropBox.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
			cropBox.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true })
			);
			await expect
				.poll(() => announcer.politeMessage)
				.toContain('left 11%, top 15%, width 80%, height 80%');

			// Resize bottom-right handle with Shift+ArrowLeft (-5% width) and ArrowUp (-1% height)
			const seHandle = page.getByRole('button', { name: 'Resize bottom-right corner' });
			await expect.element(seHandle).toBeVisible();
			const seEl = seHandle.element() as HTMLButtonElement;
			seEl.focus();
			seEl.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true })
			);
			seEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
			await expect
				.poll(() => announcer.politeMessage)
				.toContain('left 11%, top 15%, width 75%, height 79%');

			// Confirm sends updated NormalizedRect
			await page.getByRole('button', { name: 'Recognize selection' }).click();
			expect(onConfirm).toHaveBeenCalledOnce();
			const [confirmedCrop] = onConfirm.mock.calls[0] as [NormalizedRect, unknown];
			expect(confirmedCrop.x).toBeCloseTo(0.11, 4);
			expect(confirmedCrop.y).toBeCloseTo(0.15, 4);
			expect(confirmedCrop.width).toBeCloseTo(0.75, 4);
			expect(confirmedCrop.height).toBeCloseTo(0.79, 4);
		} finally {
			URL.revokeObjectURL(staged.objectUrl);
		}
	});

	it('supports single-pointer preset and percentage controls without dragging', async () => {
		await page.viewport(800, 720);
		const staged = await createStagedImage(320, 180);
		const onCancel = vi.fn();
		const onConfirm = vi.fn();

		try {
			await render(SimpleCropModal, {
				staged,
				activeModelValue: 'ollama',
				modelOptions: MODEL_OPTIONS,
				onCancel,
				onConfirm
			});

			await page.getByRole('button', { name: 'Select crop region' }).click();

			const leftInput = page.getByRole('spinbutton', { name: 'Left %' });
			await leftInput.fill('20');
			const widthInput = page.getByRole('spinbutton', { name: 'Width %' });
			await widthInput.fill('60');

			await page.getByRole('button', { name: 'Recognize selection' }).click();
			expect(onConfirm).toHaveBeenCalledOnce();
			const [confirmedCrop] = onConfirm.mock.calls[0] as [NormalizedRect, unknown];
			expect(confirmedCrop.x).toBeCloseTo(0.2, 4);
			expect(confirmedCrop.width).toBeCloseTo(0.6, 4);
		} finally {
			URL.revokeObjectURL(staged.objectUrl);
		}
	});

	it('caches surface bounds on pointerdown without calling getBoundingClientRect on pointermove and uses SVG scrim', async () => {
		await page.viewport(800, 720);
		const staged = await createStagedImage(320, 180);
		const onCancel = vi.fn();
		const onConfirm = vi.fn();
		const onImageLoad = vi.fn();

		try {
			await render(SimpleCropModal, {
				staged: { ...staged, width: 0, height: 0 },
				activeModelValue: 'ollama',
				modelOptions: MODEL_OPTIONS,
				onCancel,
				onConfirm,
				onImageLoad
			});

			// Preview image onload reports natural dimensions
			await expect.poll(() => onImageLoad.mock.calls.length).toBeGreaterThan(0);
			expect(onImageLoad).toHaveBeenCalledWith(320, 180);

			const surface = document.querySelector('.crop-surface') as HTMLDivElement;
			await expect.poll(() => surface.getBoundingClientRect().width).toBeGreaterThan(50);

			const rect = surface.getBoundingClientRect();
			const rectSpy = vi.spyOn(surface, 'getBoundingClientRect');

			surface.dispatchEvent(
				new PointerEvent('pointerdown', {
					clientX: rect.left + rect.width * 0.15,
					clientY: rect.top + rect.height * 0.15,
					button: 0,
					pointerId: 7,
					bubbles: true
				})
			);
			const callsAfterDown = rectSpy.mock.calls.length;
			expect(callsAfterDown).toBe(1);

			for (let i = 1; i <= 5; i++) {
				surface.dispatchEvent(
					new PointerEvent('pointermove', {
						clientX: rect.left + rect.width * (0.15 + i * 0.1),
						clientY: rect.top + rect.height * (0.15 + i * 0.1),
						button: 0,
						pointerId: 7,
						bubbles: true
					})
				);
			}
			// Zero forced layout reads during pointermove
			expect(rectSpy.mock.calls.length).toBe(callsAfterDown);

			surface.dispatchEvent(
				new PointerEvent('pointerup', {
					clientX: rect.left + rect.width * 0.65,
					clientY: rect.top + rect.height * 0.65,
					button: 0,
					pointerId: 7,
					bubbles: true
				})
			);

			// SVG scrim is used instead of a 9999px box-shadow on .crop-box
			await expect.poll(() => document.querySelector('svg.crop-scrim')).not.toBeNull();
			const cropBox = document.querySelector('.crop-box') as HTMLDivElement;
			expect(getComputedStyle(cropBox).boxShadow).toBe('none');
		} finally {
			URL.revokeObjectURL(staged.objectUrl);
		}
	});

	it('does not snap crop width to minimum 2% when clearing the percentage input', async () => {
		const staged = await createStagedImage();
		try {
			await render(SimpleCropModal, {
				staged,
				activeModelValue: 'ollama',
				modelOptions: MODEL_OPTIONS,
				onCancel: vi.fn(),
				onConfirm: vi.fn()
			});

			await page.getByRole('button', { name: 'Select crop region' }).click();
			const widthInput = page.getByRole('spinbutton', { name: 'Width %' });
			await widthInput.fill('60');
			await expect.element(widthInput).toHaveValue(60);

			await widthInput.fill('');
			const statusText = document.querySelector('.crop-hint')?.textContent ?? '';
			expect(statusText).toContain('60%');
			expect(statusText).not.toContain('2%');
		} finally {
			URL.revokeObjectURL(staged.objectUrl);
		}
	});
});
