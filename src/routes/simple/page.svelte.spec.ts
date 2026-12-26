import { flushSync } from 'svelte';
import { page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
import Toast from '#lib/components/ui/Toast.svelte';
import {
	getSharedOcrSettingsStore,
	resetSharedOcrSettingsStore
} from '#lib/ocr/settings.svelte.ts';
import { createFakeOcrProvider } from '#lib/ocr/test-helpers.ts';
import '#lib/styles/index.css';
import { themeStore } from '#lib/theme.svelte.ts';
import { resetToast, showToast, toastStore } from '#lib/ui/toast.svelte.ts';
import { pasteTestImage } from '#lib/workspace/test-helpers.ts';
import SimplePage from './+page.svelte';

describe('simple +page.svelte', () => {
	beforeEach(() => {
		localStorage.clear();
		resetAnnouncer();
		resetToast();
		themeStore.reset();
		resetSharedOcrSettingsStore();
		getSharedOcrSettingsStore({
			providerLoaders: {
				'onnx-worker': () => Promise.resolve(createFakeOcrProvider())
			}
		});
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
		await expect.element(canvasLink).toHaveAttribute('href', '/');
		await expect
			.element(page.getByRole('button', { name: 'Clear conversation' }))
			.not.toBeInTheDocument();

		// Paste image -> opens Quick Preview & Crop modal
		await pasteTestImage(320, 180);
		const recognizeBtn = page.getByRole('button', { name: 'Recognize full image' });
		await expect.element(recognizeBtn).toBeVisible();

		// Send full image -> fake OCR completes and renders KaTeX
		await recognizeBtn.click();
		await expect.poll(() => container.querySelector('.math-preview .katex')).not.toBeNull();

		// Copy $$...$$ formats with formatForLlm
		await page.getByRole('button', { name: /Copy \$\$…\$\$/ }).click();
		expect(writeText).toHaveBeenCalledWith(expect.stringContaining('$$'));
		expect(writeText).toHaveBeenCalledWith(expect.stringContaining('\\int'));

		// Edit LaTeX inline and verify live KaTeX preview updates
		const editBtn = page.getByRole('button', { name: 'Edit' });
		await editBtn.click();
		const textarea = page.getByRole('textbox', { name: /LaTeX source/ });
		await expect.element(textarea).toBeVisible();
		await textarea.fill('E = mc^2');

		// Copy raw copies edited LaTeX
		await page.getByRole('button', { name: 'Copy raw' }).click();
		expect(writeText).toHaveBeenLastCalledWith('E = mc^2');

		// Rerun restores fake OCR output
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

	it('loads a bundled sample math image from the empty state into preview', async () => {
		await page.viewport(390, 844);
		const { container } = await render(SimplePage);

		const sampleHeading = page.getByRole('heading', { level: 2, name: 'Try a sample' });
		await expect.element(sampleHeading).toBeVisible();
		const sampleRegion = page.getByRole('region', { name: 'Try a sample' });
		await expect.element(sampleRegion).toBeVisible();
		expect(sampleRegion.element().getAttribute('aria-labelledby')).toBe(sampleHeading.element().id);
		expect(container.querySelectorAll('div[aria-label]:not([role])').length).toBe(0);

		const sampleThumbs = Array.from(
			container.querySelectorAll<HTMLImageElement>('img.sample-thumb')
		);
		expect(sampleThumbs.length).toBeGreaterThan(0);
		for (const thumb of sampleThumbs) {
			expect(thumb.getAttribute('alt')).toBe('');
		}

		const sampleBtn = page.getByRole('button', { name: /Try sample: Gaussian integral/i });
		await expect.element(sampleBtn).toBeVisible();
		await sampleBtn.click();

		await expect.element(page.getByRole('button', { name: 'Recognize full image' })).toBeVisible();
	});

	it('triggers only one fetch when clicking sample buttons rapidly', async () => {
		await page.viewport(390, 844);
		let resolveFetch!: (response: Response) => void;
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
			() =>
				new Promise<Response>((resolve) => {
					resolveFetch = resolve;
				})
		);

		try {
			await render(SimplePage);
			const sampleBtn = page.getByRole('button', { name: /Try sample: Gaussian integral/i });
			const el = sampleBtn.element() as HTMLButtonElement;
			el.click();
			el.click();

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			await expect.element(sampleBtn).toBeDisabled();

			resolveFetch(new Response(null, { status: 500 }));
			await expect.element(sampleBtn).toBeEnabled();
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('reflows header and sample cards within 320px width in empty and populated states without horizontal scroll', async () => {
		await page.viewport(320, 568);
		await render(LiveAnnouncer);
		const { container } = await render(SimplePage);

		const assertInside320 = (el: Element | null, label: string) => {
			expect(el, `${label} should exist`).not.toBeNull();
			const rect = el!.getBoundingClientRect();
			expect(rect.width, `${label} width`).toBeGreaterThan(0);
			expect(rect.left, `${label} left`).toBeGreaterThanOrEqual(0);
			expect(rect.right, `${label} right`).toBeLessThanOrEqual(320.5);
		};

		// Empty state: no horizontal overflow, header controls & both sample cards fit inside 320px
		expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);

		assertInside320(page.getByRole('link', { name: 'Deriv home' }).element(), 'Brand link (empty)');
		assertInside320(
			page.getByRole('link', { name: /open infinite canvas/i }).element(),
			'Canvas link (empty)'
		);
		assertInside320(
			page.getByRole('button', { name: /^OCR settings:/ }).element(),
			'Model pill (empty)'
		);
		assertInside320(
			page.getByRole('button', { name: /^Theme:/ }).element(),
			'Theme toggle (empty)'
		);

		const sampleCards = Array.from(container.querySelectorAll('.sample-card'));
		expect(sampleCards.length).toBe(2);
		for (const [idx, card] of sampleCards.entries()) {
			assertInside320(card, `Sample card ${idx + 1}`);
		}

		await pasteTestImage(640, 220);
		await page.getByRole('button', { name: 'Recognize full image' }).click();
		await expect.poll(() => container.querySelector('.math-preview .katex')).not.toBeNull();

		// Populated state: still no horizontal overflow and Clear button fits inside 320px
		expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
		assertInside320(
			page.getByRole('link', { name: 'Deriv home' }).element(),
			'Brand link (populated)'
		);
		assertInside320(
			page.getByRole('link', { name: /open infinite canvas/i }).element(),
			'Canvas link (populated)'
		);
		assertInside320(
			page.getByRole('button', { name: /^OCR settings:/ }).element(),
			'Model pill (populated)'
		);
		assertInside320(
			page.getByRole('button', { name: /^Theme:/ }).element(),
			'Theme toggle (populated)'
		);
		assertInside320(
			page.getByRole('button', { name: 'Clear conversation' }).element(),
			'Clear button (populated)'
		);
	});

	it('un-sticks header and scrolls settings and crop dialogs cleanly at 320x256px (400% zoom)', async () => {
		await page.viewport(320, 256);
		const { container } = await render(SimplePage);

		// Header un-sticks on short viewports (WCAG C34)
		const header = container.querySelector('header.simple-header');
		expect(header).not.toBeNull();
		expect(getComputedStyle(header!).position).toBe('static');

		// 1. Settings dialog: bounded height, internal vertical scroll, lowest controls reachable
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.toBeVisible();
		const settingsDialog = document.querySelector<HTMLDialogElement>(
			'dialog.simple-settings-dialog'
		);
		expect(settingsDialog).not.toBeNull();
		expect(settingsDialog!.open).toBe(true);
		const settingsDialogRect = settingsDialog!.getBoundingClientRect();
		expect(settingsDialogRect.height).toBeLessThanOrEqual(256);
		expect(settingsDialogRect.bottom).toBeLessThanOrEqual(256.5);

		const settingsBody = settingsDialog!.querySelector<HTMLElement>('.settings-body');
		expect(settingsBody).not.toBeNull();
		expect(settingsBody!.scrollHeight).toBeGreaterThan(settingsBody!.clientHeight);

		// Scroll to Flush cache button at bottom of ONNX settings
		const flushBtn = page.getByRole('button', { name: 'Flush cache' });
		const flushEl = flushBtn.element();
		flushEl.scrollIntoView({ block: 'end' });
		await expect.poll(() => flushEl.getBoundingClientRect().bottom).toBeLessThanOrEqual(256.5);
		expect(flushEl.getBoundingClientRect().top).toBeGreaterThanOrEqual(settingsDialogRect.top - 1);

		// Switch to Ollama provider and verify provider inputs are scrollable and editable
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('ollama');
		const modelInput = page.getByRole('textbox', { name: 'Model Name' });
		modelInput.element().scrollIntoView({ block: 'center' });
		await modelInput.fill('qwen2.5vl:7b');
		await expect.element(modelInput).toHaveValue('qwen2.5vl:7b');

		// Switch back to ONNX OCR and close settings
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('onnx-worker');
		await page.getByRole('button', { name: 'Close settings' }).click();

		// 2. Crop modal: bounded height, scrollable body, scaled image, 2-column narrow grid, reachable footer
		await pasteTestImage(640, 220);
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'Preview & crop' }))
			.toBeVisible();
		const cropDialog = document.querySelector<HTMLDialogElement>('dialog.crop-dialog');
		expect(cropDialog).not.toBeNull();
		expect(cropDialog!.open).toBe(true);
		const cropDialogRect = cropDialog!.getBoundingClientRect();
		expect(cropDialogRect.height).toBeLessThanOrEqual(256);
		expect(cropDialogRect.bottom).toBeLessThanOrEqual(256.5);

		const cropBody = cropDialog!.querySelector<HTMLElement>('.crop-modal-body');
		expect(cropBody).not.toBeNull();
		expect(cropBody!.scrollHeight).toBeGreaterThan(cropBody!.clientHeight);

		// Image stays scaled inside .crop-stage
		const cropStage = cropDialog!.querySelector<HTMLElement>('.crop-stage')!;
		const cropImage = cropDialog!.querySelector<HTMLImageElement>('.crop-image')!;
		await expect.poll(() => cropImage.getBoundingClientRect().width).toBeGreaterThan(50);
		expect(cropImage.getBoundingClientRect().right).toBeLessThanOrEqual(
			cropStage.getBoundingClientRect().right + 1
		);

		// Activate crop region and verify 2-column reflow of .crop-adjust-row
		const selectRegionBtn = page.getByRole('button', { name: 'Select crop region' });
		selectRegionBtn.element().scrollIntoView({ block: 'center' });
		await selectRegionBtn.click();

		const leftInput = page.getByRole('spinbutton', { name: 'Left %' });
		const topInput = page.getByRole('spinbutton', { name: 'Top %' });
		const widthInput = page.getByRole('spinbutton', { name: 'Width %' });
		const heightInput = page.getByRole('spinbutton', { name: 'Height %' });

		leftInput.element().scrollIntoView({ block: 'center' });
		const leftRect = leftInput.element().getBoundingClientRect();
		const topRect = topInput.element().getBoundingClientRect();
		const widthRect = widthInput.element().getBoundingClientRect();
		const heightRect = heightInput.element().getBoundingClientRect();
		expect(Math.abs(leftRect.top - topRect.top)).toBeLessThanOrEqual(2);
		expect(widthRect.top).toBeGreaterThan(leftRect.bottom - 1);
		expect(Math.abs(widthRect.top - heightRect.top)).toBeLessThanOrEqual(2);

		await leftInput.fill('15');
		await expect.element(leftInput).toHaveValue(15);

		// Scroll to model selector, Cancel, and Recognize buttons
		const modelSelect = page.getByRole('combobox', { name: 'Model for this image' });
		modelSelect.element().scrollIntoView({ block: 'center' });
		await expect.element(modelSelect).toBeVisible();

		const cancelBtn = page.getByRole('button', { name: 'Cancel' });
		const recognizeBtn = page.getByRole('button', { name: 'Recognize selection' });
		recognizeBtn.element().scrollIntoView({ block: 'end' });
		await expect.element(cancelBtn).toBeVisible();
		await expect.element(recognizeBtn).toBeVisible();
		expect(cancelBtn.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(256.5);
		expect(recognizeBtn.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(256.5);

		// Confirm recognition works from zoomed viewport
		await recognizeBtn.click();
		await expect.poll(() => container.querySelector('.math-preview .katex')).not.toBeNull();
	});

	it('never drops focus to document.body on sample confirm, Rerun, Delete, or Clear', async () => {
		await page.viewport(390, 844);
		await render(LiveAnnouncer);
		const { container } = await render(SimplePage);

		// 1. Sample card confirmation unmounts .empty-state; focus moves to new turn card or #simple-main
		const sampleBtn = page.getByRole('button', { name: /Try sample: Gaussian integral/i });
		(sampleBtn.element() as HTMLElement).focus();
		await sampleBtn.click();
		await page.getByRole('button', { name: 'Recognize full image' }).click();
		await expect.poll(() => container.querySelectorAll('.turn-exchange').length).toBe(1);
		await expect.poll(() => container.querySelector('.math-preview .katex')).not.toBeNull();
		await expect.poll(() => document.activeElement).not.toBe(document.body);
		expect(
			document.activeElement?.closest('.turn-exchange') !== null ||
				document.activeElement?.id === 'simple-main'
		).toBe(true);

		// 2. Rerun keeps focus off document.body
		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		await expect.poll(() => container.querySelector('.math-preview .katex')).not.toBeNull();
		await expect.poll(() => document.activeElement).not.toBe(document.body);

		// 3. Add a second turn, delete the first turn -> focus moves to the surviving neighbor turn
		await pasteTestImage(320, 180, 'second.png');
		await page.getByRole('button', { name: 'Recognize full image' }).click();
		await expect.poll(() => container.querySelectorAll('.turn-exchange').length).toBe(2);

		await page.getByRole('button', { name: 'Delete recognition 1' }).click();
		await expect.poll(() => container.querySelectorAll('.turn-exchange').length).toBe(1);
		await expect.poll(() => document.activeElement).not.toBe(document.body);
		expect(document.activeElement?.closest('.turn-exchange')).not.toBeNull();

		// 4. Clear conversation unmounts Clear button -> focus moves to #simple-main (not document.body)
		const clearBtn = page.getByRole('button', { name: 'Clear conversation' });
		await clearBtn.click();
		await expect.element(clearBtn).not.toBeInTheDocument();
		await expect.poll(() => document.activeElement).toBe(document.getElementById('simple-main'));
	});

	it('ignores image paste inside typing targets and supports items/files fallbacks for paste and drop', async () => {
		await page.viewport(390, 844);
		await render(LiveAnnouncer);
		const { container } = await render(SimplePage);

		const makePngFile = (name: string) => {
			const canvas = document.createElement('canvas');
			canvas.width = 40;
			canvas.height = 20;
			const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) =>
				c.charCodeAt(0)
			);
			return new File([bytes], name, { type: 'image/png' });
		};

		const makeEventWithTransfer = <T extends Event>(
			event: T,
			prop: 'clipboardData' | 'dataTransfer',
			transfer: {
				items: Array<{ kind: string; type: string; getAsFile: () => File | null }>;
				files: File[];
				types?: string[];
				dropEffect?: string;
			}
		) => {
			Object.defineProperty(event, prop, {
				value: transfer,
				configurable: true
			});
			return event;
		};

		// 1. Paste inside an <input> and <textarea> must be ignored
		const input = document.createElement('input');
		const textarea = document.createElement('textarea');
		container.append(input, textarea);
		const imgFile = makePngFile('ignored.png');

		for (const target of [input, textarea]) {
			const pasteEvt = makeEventWithTransfer(
				new Event('paste', { bubbles: true, cancelable: true }),
				'clipboardData',
				{
					items: [{ kind: 'file', type: 'image/png', getAsFile: () => imgFile }],
					files: [imgFile]
				}
			);
			target.dispatchEvent(pasteEvt);
			expect(pasteEvt.defaultPrevented).toBe(false);
		}
		expect(document.querySelector('dialog.crop-dialog')).toBeNull();
		input.remove();
		textarea.remove();

		// 2. Non-image file drags do not show the drop overlay
		const textFile = new File(['hello'], 'note.txt', { type: 'text/plain' });
		const nonImageDrag = makeEventWithTransfer(
			new Event('dragenter', { bubbles: true, cancelable: true }),
			'dataTransfer',
			{
				items: [{ kind: 'file', type: 'text/plain', getAsFile: () => textFile }],
				files: [textFile],
				types: ['Files']
			}
		);
		window.dispatchEvent(nonImageDrag);
		expect(container.querySelector('.drop-overlay')).toBeNull();
		expect(nonImageDrag.defaultPrevented).toBe(false);

		// 3. Image drag via items shows drop overlay and dragover sets dropEffect = 'copy'
		const imageDragEnter = makeEventWithTransfer(
			new Event('dragenter', { bubbles: true, cancelable: true }),
			'dataTransfer',
			{
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imgFile }],
				files: [],
				types: ['Files']
			}
		);
		window.dispatchEvent(imageDragEnter);
		expect(imageDragEnter.defaultPrevented).toBe(true);
		await expect.poll(() => container.querySelector('.drop-overlay')).not.toBeNull();

		const dragOverTransfer = {
			items: [{ kind: 'file', type: 'image/png', getAsFile: () => imgFile }],
			files: [] as File[],
			types: ['Files'],
			dropEffect: 'none'
		};
		const imageDragOver = makeEventWithTransfer(
			new Event('dragover', { bubbles: true, cancelable: true }),
			'dataTransfer',
			dragOverTransfer
		);
		window.dispatchEvent(imageDragOver);
		expect(imageDragOver.defaultPrevented).toBe(true);
		expect(dragOverTransfer.dropEffect).toBe('copy');

		// 4. Drop extracts image from items fallback when files is empty
		const itemsOnlyDrop = makeEventWithTransfer(
			new Event('drop', { bubbles: true, cancelable: true }),
			'dataTransfer',
			{
				items: [
					{ kind: 'file', type: 'image/png', getAsFile: () => makePngFile('drop-items.png') }
				],
				files: []
			}
		);
		window.dispatchEvent(itemsOnlyDrop);
		expect(itemsOnlyDrop.defaultPrevented).toBe(true);
		await expect.poll(() => container.querySelector('.drop-overlay')).toBeNull();
		await expect.element(page.getByRole('button', { name: 'Recognize full image' })).toBeVisible();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect
			.element(page.getByRole('button', { name: 'Recognize full image' }))
			.not.toBeInTheDocument();

		// 5. Paste extracts image from files fallback when items is empty
		const filesOnlyPaste = makeEventWithTransfer(
			new Event('paste', { bubbles: true, cancelable: true }),
			'clipboardData',
			{
				items: [],
				files: [makePngFile('paste-files.png')]
			}
		);
		window.dispatchEvent(filesOnlyPaste);
		expect(filesOnlyPaste.defaultPrevented).toBe(true);
		await expect.element(page.getByRole('button', { name: 'Recognize full image' })).toBeVisible();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect
			.element(page.getByRole('button', { name: 'Recognize full image' }))
			.not.toBeInTheDocument();

		// 6. Drop extracts image from files fallback when items is empty
		const filesOnlyDrop = makeEventWithTransfer(
			new Event('drop', { bubbles: true, cancelable: true }),
			'dataTransfer',
			{
				items: [],
				files: [makePngFile('drop-files.png')]
			}
		);
		window.dispatchEvent(filesOnlyDrop);
		expect(filesOnlyDrop.defaultPrevented).toBe(true);
		await expect.element(page.getByRole('button', { name: 'Recognize full image' })).toBeVisible();
	});

	it('renders toasts above open settings and crop modals on /simple and dismisses toast before modal on Escape', async () => {
		await page.viewport(390, 844);
		const sharedRegistry = createFocusRegistry();
		const ctx = new Map([[FOCUS_REGISTRY_CONTEXT_KEY, sharedRegistry]]);
		await render(LiveAnnouncer);
		await render(Toast, { context: ctx });
		await render(SimplePage, { context: ctx });

		// 1. Settings modal + toast
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.toBeVisible();

		const settingsDialog = document.querySelector<HTMLDialogElement>(
			'dialog.simple-settings-dialog[open]'
		)!;
		showToast('Flushed 1 model cache', { tone: 'status', durationMs: 10_000 });
		flushSync();

		const settingsToast = document.querySelector<HTMLElement>('.toast')!;
		expect(settingsDialog.contains(settingsToast)).toBe(true);
		expect(settingsToast.matches(':popover-open')).toBe(true);
		await expect.element(page.getByRole('status')).toHaveTextContent('Flushed 1 model cache');

		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(toastStore.message).toBeNull();
		expect(settingsDialog.open).toBe(true);

		await userEvent.keyboard('{Escape}');
		flushSync();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.not.toBeInTheDocument();

		// 2. Crop modal + error toast
		await pasteTestImage(320, 180, 'modal-toast.png');
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'Preview & crop' }))
			.toBeVisible();
		const cropDialog = document.querySelector<HTMLDialogElement>('dialog.crop-dialog[open]')!;
		showToast('Failed to prepare image', { tone: 'error' });
		flushSync();

		const cropToast = document.querySelector<HTMLElement>('.toast')!;
		expect(cropDialog.contains(cropToast)).toBe(true);
		expect(cropToast.matches(':popover-open')).toBe(true);
		await expect.element(page.getByRole('alert')).toHaveTextContent('Failed to prepare image');

		const dismissBtn = page.getByRole('button', { name: 'Dismiss notification' });
		await expect.element(dismissBtn).toBeVisible();
		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(toastStore.message).toBeNull();
		expect(cropDialog.open).toBe(true);

		await userEvent.keyboard('{Escape}');
		flushSync();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'Preview & crop' }))
			.not.toBeInTheDocument();
	});
});
