import { flushSync } from 'svelte';
import { page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import { clearCanvasState } from '#lib/workspace/storage.ts';
import { dragCaptureBox, pasteTestImage } from '#lib/workspace/test-helpers.ts';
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
import { workspacePreferences } from '#lib/workspace/preferences.svelte.ts';
import Page from './+page.svelte';

describe('+page.svelte', () => {
	beforeEach(async () => {
		localStorage.clear();
		workspacePreferences.clear();
		await clearCanvasState();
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
	it('renders the Deriv toolbar, bottom brand mark, theme switcher, and settings', async () => {
		await page.viewport(1280, 800);
		await render(LiveAnnouncer);
		await render(Page);

		const brandMark = page.getByLabelText('Deriv logo');
		await expect.element(brandMark).toBeVisible();
		expect(brandMark.element().querySelector('svg path')).not.toBeNull();
		const writeBtn = page.getByRole('button', { name: 'Write' });
		await expect.element(writeBtn).toHaveClass('active');

		// Hovering an active monochrome button must keep its accent background (not flip to subtle gray)
		const activeBgBefore = getComputedStyle(writeBtn.element()).backgroundColor;
		await writeBtn.hover();
		expect(getComputedStyle(writeBtn.element()).backgroundColor).toBe(activeBgBefore);

		// Verify recessed shell vs. elevated foreground canvas sheet layering
		const toolbarEl = page.getByRole('complementary', { name: 'Deriv toolbar' }).element();
		const toolsEl = page.getByRole('toolbar', { name: 'Canvas tools' }).element();
		const stageEl = document.querySelector('.canvas-stage')!;
		const grainEl = document.querySelector('.paper-grain')!;
		const canvasEl = document.querySelector('canvas')!;
		expect(toolbarEl.contains(toolsEl)).toBe(true);
		expect(toolbarEl.contains(brandMark.element())).toBe(true);
		expect(Number(getComputedStyle(stageEl).zIndex)).toBeGreaterThan(
			Number(getComputedStyle(toolbarEl).zIndex)
		);
		expect(Number(getComputedStyle(grainEl).opacity)).toBeLessThan(0.1);
		expect(getComputedStyle(canvasEl).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');

		await page.getByRole('button', { name: 'Erase' }).click();
		await expect.element(page.getByRole('button', { name: 'Erase' })).toHaveClass('active');

		await page.getByRole('button', { name: 'L', exact: true }).click();
		await expect.element(writeBtn).toHaveClass('active');

		expect(document.querySelector('.mode-guide')).toBeNull();
		expect(document.querySelector('.hint')).toBeNull();

		await page.getByRole('button', { name: 'Capture' }).click();
		await expect.element(page.getByRole('button', { name: 'Capture' })).toHaveClass('active');
		const modeGuideEl = document.querySelector('.mode-guide')!;
		expect(modeGuideEl.getAttribute('data-mode')).toBe('capture');

		// Toggle wide <-> thin sidebar and verify zero icon/logo coordinate shift,
		// accessible tooltip on keyboard focus, and WCAG >= 24px target size
		const workspaceEl = document.querySelector('.workspace')!;
		const brandSvgEl = document.querySelector('.brand-mark-svg')!;
		const writeSvgEl = writeBtn.element().querySelector('svg')!;
		const brandBefore = brandSvgEl.getBoundingClientRect();
		const writeBefore = writeSvgEl.getBoundingClientRect();
		// WCAG 2.5.3: .zoom-btn accessible name starts with visible "{zoomPercent}%" in wide and thin states
		const zoomBtn = page.getByRole('button', { name: '100% reset zoom' });
		await expect.element(zoomBtn).toBeVisible();
		expect(zoomBtn.element().textContent?.trim()).toBe('100%');

		const collapseBtn = page.getByRole('button', { name: 'Collapse sidebar' });
		expect(workspaceEl.classList.contains('sidebar-thin')).toBe(false);
		expect(collapseBtn.element().getAttribute('aria-expanded')).toBe('true');
		await collapseBtn.click();
		expect(workspaceEl.classList.contains('sidebar-thin')).toBe(true);
		await expect.element(page.getByRole('button', { name: '100% reset zoom' })).toBeVisible();
		expect(Math.round(brandSvgEl.getBoundingClientRect().x)).toBe(Math.round(brandBefore.x));
		expect(Math.round(brandSvgEl.getBoundingClientRect().y)).toBe(Math.round(brandBefore.y));
		expect(Math.round(writeSvgEl.getBoundingClientRect().x)).toBe(Math.round(writeBefore.x));
		expect(Math.round(writeSvgEl.getBoundingClientRect().y)).toBe(Math.round(writeBefore.y));

		// Pen size buttons in thin mode must still meet WCAG 24px minimum height
		const thinSizeRect = page
			.getByRole('button', { name: 'M', exact: true })
			.element()
			.getBoundingClientRect();
		expect(thinSizeRect.height).toBeGreaterThanOrEqual(24);

		// Focusing a thin-mode button reveals a keyboard-accessible tooltip linked with aria-describedby
		(writeBtn.element() as HTMLButtonElement).focus();
		const tooltip = page.getByRole('tooltip');
		await expect.element(tooltip).toHaveTextContent('Write (W)');
		expect(writeBtn.element().getAttribute('aria-describedby')).toBe(tooltip.element().id);
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
		expect(document.activeElement).toBe(writeBtn.element());

		const expandBtn = page.getByRole('button', { name: 'Expand sidebar' });
		expect(expandBtn.element().getAttribute('aria-expanded')).toBe('false');
		await expandBtn.click();
		expect(workspaceEl.classList.contains('sidebar-thin')).toBe(false);

		// Cycle theme: System -> Dark -> Light and verify shared themeStore sync
		await page.getByRole('button', { name: 'Theme: System' }).click();
		await expect.element(page.getByRole('button', { name: 'Theme: Dark' })).toBeInTheDocument();
		expect(themeStore.resolvedTheme).toBe('dark');
		await page.getByRole('button', { name: 'Theme: Dark' }).click();
		await expect.element(page.getByRole('button', { name: 'Theme: Light' })).toBeInTheDocument();
		expect(themeStore.resolvedTheme).toBe('light');

		const settingsTrigger = page.getByRole('button', { name: /^OCR settings:/ });
		expect(settingsTrigger.element().getAttribute('aria-expanded')).toBe('false');
		expect(settingsTrigger.element().hasAttribute('aria-pressed')).toBe(false);
		expect(settingsTrigger.element().getAttribute('aria-controls')).toBe('ocr-settings-panel');
		await settingsTrigger.click();
		expect(settingsTrigger.element().getAttribute('aria-expanded')).toBe('true');
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.toBeVisible();
		const providerSelect = page.getByRole('combobox', { name: 'Default OCR provider' });
		expect(document.activeElement).toBe(providerSelect.element());
		await expect.element(providerSelect).toHaveValue('onnx-worker');
		const pix2textRadio = page.getByRole('radio', { name: /Pix2Text MFR 1.5/ });
		const textellerRadio = page.getByRole('radio', { name: /TexTeller 3 fp16/ });
		await expect.element(pix2textRadio).toHaveAttribute('aria-checked', 'true');
		await textellerRadio.click();
		await expect.element(textellerRadio).toHaveAttribute('aria-checked', 'true');
		await expect.element(page.getByRole('button', { name: 'Flush cache' })).toBeDisabled();
		await page.getByRole('button', { name: 'Close settings' }).click();
		expect(document.activeElement).toBe(settingsTrigger.element());
	});

	async function dragCapture(x1: number, y1: number, x2: number, y2: number, pointerId = 50) {
		await page.getByRole('button', { name: 'Capture' }).click();
		dragCaptureBox(document.querySelector('canvas')!, x1, y1, x2, y2, pointerId);
	}

	it('places pasted screenshots without auto-OCR and captures exact sub-regions over them', async () => {
		await page.viewport(1280, 800);
		await render(Page);

		await pasteTestImage(320, 180, 'equation.png');

		// Pasting an image enables Clear and Delete selected, without auto-running OCR
		const clearBtn = page.getByRole('button', { name: 'Clear' });
		await expect.element(clearBtn).toBeEnabled();
		await expect.element(page.getByRole('button', { name: 'Delete selected' })).toBeEnabled();
		expect(document.querySelectorAll('.capture-tab').length).toBe(0);

		// Drag a sub-region capture box over the left half of the centered image
		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const centerX = stageRect.left + stageRect.width / 2;
		const centerY = stageRect.top + stageRect.height / 2;
		await dragCapture(centerX - 120, centerY - 50, centerX - 10, centerY + 30, 51);

		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);

		const popover = page.getByRole('textbox');
		await expect.element(popover).toBeVisible();
		expect((popover.element() as HTMLTextAreaElement).value).toContain('\\int');

		// Drag a second sub-region capture box over the right half of the same image
		await dragCapture(centerX + 10, centerY - 50, centerX + 120, centerY + 30, 52);
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);

		// Moving the image in Select mode moves both attached capture boxes with it
		await page.getByRole('button', { name: 'Select' }).click();
		const canvasEl = document.querySelector('canvas')!;
		const tab0Before = document.querySelectorAll('.capture-tab')[0].getBoundingClientRect();
		// Click the image outside both capture boxes (bottom margin of the 320x180 centered image)
		const imgGrabX = centerX;
		const imgGrabY = centerY + 65;
		canvasEl.dispatchEvent(
			new PointerEvent('pointerdown', {
				clientX: imgGrabX,
				clientY: imgGrabY,
				button: 0,
				pointerId: 53,
				bubbles: true
			})
		);
		canvasEl.dispatchEvent(
			new PointerEvent('pointermove', {
				clientX: imgGrabX + 60,
				clientY: imgGrabY + 30,
				button: 0,
				pointerId: 53,
				bubbles: true
			})
		);
		canvasEl.dispatchEvent(
			new PointerEvent('pointerup', {
				clientX: imgGrabX + 60,
				clientY: imgGrabY + 30,
				button: 0,
				pointerId: 53,
				bubbles: true
			})
		);
		await expect
			.poll(() => document.querySelectorAll('.capture-tab')[0].getBoundingClientRect().left)
			.toBeGreaterThan(tab0Before.left + 40);

		// Deleting the selected image also deletes the capture boxes on top of it, and Ctrl+Z restores them
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })
		);
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(0);
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
		);
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);

		// Clear button opens confirmation dialog and clears when confirmed
		await expect.element(clearBtn).toBeEnabled();
		await clearBtn.click();
		await expect.element(page.getByRole('dialog')).toBeVisible();
		await page.getByRole('button', { name: /Clear canvas/i }).click();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(0);
	});

	it('copies and pastes a selected capture group via Ctrl+C and Ctrl+V', async () => {
		await page.viewport(1280, 800);
		await render(Page);

		await pasteTestImage(160, 80, 'eq.png');
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();

		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const centerX = stageRect.left + stageRect.width / 2;
		const centerY = stageRect.top + stageRect.height / 2;
		await dragCapture(centerX - 60, centerY - 30, centerX + 60, centerY + 30, 60);

		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);
		const firstTab = document.querySelector('.capture-tab')!;
		expect(firstTab.classList.contains('selected')).toBe(true);

		// Wait for OCR to populate latex before copying
		const textarea = page.getByRole('textbox', { name: 'LaTeX source for capture 1' });
		await expect.element(textarea).toBeVisible();
		await expect.poll(() => (textarea.element() as HTMLTextAreaElement).value).toContain('\\int');

		// Copy selected capture group and paste duplicate
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true })
		);
		window.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true }));

		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);
		const tabs = document.querySelectorAll('.capture-tab');
		expect(tabs[0].classList.contains('selected')).toBe(false);
		expect(tabs[1].classList.contains('selected')).toBe(true);

		// Press S to activate Select mode and verify Select button is active
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true })
		);
		await expect.element(page.getByRole('button', { name: 'Select' })).toHaveClass('active');

		// Click in Select mode on the first capture box selects it and deselects the second
		const canvasEl = document.querySelector('canvas')!;
		const firstTabRect = tabs[0].getBoundingClientRect();
		canvasEl.dispatchEvent(
			new PointerEvent('pointerdown', {
				clientX: firstTabRect.left + firstTabRect.width / 2,
				clientY: firstTabRect.top + 5,
				button: 0,
				pointerId: 1,
				bubbles: true
			})
		);
		canvasEl.dispatchEvent(
			new PointerEvent('pointerup', {
				clientX: firstTabRect.left + firstTabRect.width / 2,
				clientY: firstTabRect.top + 5,
				button: 0,
				pointerId: 1,
				bubbles: true
			})
		);
		flushSync();
		expect(tabs[0].classList.contains('selected')).toBe(true);
		expect(tabs[1].classList.contains('selected')).toBe(false);
		await page.getByRole('button', { name: 'Write' }).click();

		// Dragging the Move handle in Write mode repositions the capture group
		const moveHandle = tabs[0].querySelector('[aria-label="Move capture 1"]')!;
		const beforeRect = tabs[0].getBoundingClientRect();
		moveHandle.dispatchEvent(
			new PointerEvent('pointerdown', {
				clientX: beforeRect.left + 10,
				clientY: beforeRect.top + 10,
				button: 0,
				pointerId: 2,
				bubbles: true
			})
		);
		moveHandle.dispatchEvent(
			new PointerEvent('pointermove', {
				clientX: beforeRect.left + 90,
				clientY: beforeRect.top + 50,
				button: 0,
				pointerId: 2,
				bubbles: true
			})
		);
		moveHandle.dispatchEvent(
			new PointerEvent('pointerup', {
				clientX: beforeRect.left + 90,
				clientY: beforeRect.top + 50,
				button: 0,
				pointerId: 2,
				bubbles: true
			})
		);
		await expect
			.poll(() => tabs[0].getBoundingClientRect().left)
			.toBeGreaterThan(beforeRect.left + 60);
		expect(tabs[0].getBoundingClientRect().top).toBeGreaterThan(beforeRect.top + 20);

		// Docked capture inspector stays beside the canvas instead of overlapping it
		const inspectorEl = document.querySelector('.inspector-shell')!;
		const stageRectNow = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const inspectorRect = inspectorEl.getBoundingClientRect();
		expect(inspectorRect.left).toBeGreaterThanOrEqual(stageRectNow.right - 2);
		expect(document.querySelector('.popover.docked')).not.toBeNull();

		// Ctrl+click adds the second capture box to the selection without deselecting the first
		const secondTabRect = tabs[1].getBoundingClientRect();
		canvasEl.dispatchEvent(
			new PointerEvent('pointerdown', {
				clientX: secondTabRect.left + secondTabRect.width / 2,
				clientY: secondTabRect.top + 5,
				button: 0,
				pointerId: 3,
				ctrlKey: true,
				bubbles: true
			})
		);
		canvasEl.dispatchEvent(
			new PointerEvent('pointerup', {
				clientX: secondTabRect.left + secondTabRect.width / 2,
				clientY: secondTabRect.top + 5,
				button: 0,
				pointerId: 3,
				ctrlKey: true,
				bubbles: true
			})
		);
		flushSync();
		expect(tabs[0].classList.contains('selected')).toBe(true);
		expect(tabs[1].classList.contains('selected')).toBe(true);

		// Dragging the Move handle moves both selected capture groups together
		const tab1Before = tabs[1].getBoundingClientRect();
		const dragStart = tabs[0].getBoundingClientRect();
		moveHandle.dispatchEvent(
			new PointerEvent('pointerdown', {
				clientX: dragStart.left + 10,
				clientY: dragStart.top + 10,
				button: 0,
				pointerId: 4,
				bubbles: true
			})
		);
		moveHandle.dispatchEvent(
			new PointerEvent('pointermove', {
				clientX: dragStart.left + 50,
				clientY: dragStart.top + 10,
				button: 0,
				pointerId: 4,
				bubbles: true
			})
		);
		moveHandle.dispatchEvent(
			new PointerEvent('pointerup', {
				clientX: dragStart.left + 50,
				clientY: dragStart.top + 10,
				button: 0,
				pointerId: 4,
				bubbles: true
			})
		);
		await expect
			.poll(() => tabs[1].getBoundingClientRect().left)
			.toBeGreaterThan(tab1Before.left + 30);

		// Pressing X opens the clear confirm dialog with the safe Cancel button focused
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true })
		);
		await expect.element(page.getByRole('dialog')).toBeVisible();
		expect(document.activeElement?.hasAttribute('data-cancel-dialog')).toBe(true);
		await page.getByRole('button', { name: /Cancel/i }).click();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);

		// Delete selected captures via Delete keybind, then undo with Ctrl+Z
		const deleteSelectedBtn = page.getByRole('button', { name: 'Delete selected' });
		await expect.element(deleteSelectedBtn).toBeEnabled();
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })
		);
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(0);
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
		);
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);

		// Double-clicking a capture box in Select mode toggles its popover
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true })
		);
		const popoversBefore = document.querySelectorAll('.popover').length;
		const targetTab = document.querySelectorAll('.capture-tab')[0].getBoundingClientRect();
		canvasEl.dispatchEvent(
			new MouseEvent('dblclick', {
				clientX: targetTab.left + targetTab.width / 2,
				clientY: targetTab.top + 5,
				bubbles: true
			})
		);
		await expect.poll(() => document.querySelectorAll('.popover').length).not.toBe(popoversBefore);

		// Escape toggles all popovers closed and back open
		if (document.querySelectorAll('.popover').length === 0) {
			window.dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
			);
			await expect.poll(() => document.querySelectorAll('.popover').length).toBeGreaterThan(0);
		}
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await expect.poll(() => document.querySelectorAll('.popover').length).toBe(0);
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await expect.poll(() => document.querySelectorAll('.popover').length).toBeGreaterThan(0);
	});

	it('docks captures and settings in a resizable side inspector with outline switching and BYOK radio toggle', async () => {
		await page.viewport(1280, 800);
		await render(Page);

		// Settings panel docks beside canvas and uses radio buttons for the 2-option BYOK vendor picker
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		const settingsEl = document.querySelector('.settings-panel')!;
		expect(settingsEl).not.toBeNull();
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('byok');
		const geminiRadio = page.getByRole('radio', { name: 'Google Gemini' });
		const openaiRadio = page.getByRole('radio', { name: 'OpenAI' });
		await expect.element(geminiRadio).toHaveAttribute('aria-checked', 'true');
		await openaiRadio.click();
		await expect.element(openaiRadio).toHaveAttribute('aria-checked', 'true');

		// Switch back to ONNX OCR and close settings
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('onnx-worker');
		await page.getByRole('button', { name: 'Close settings' }).click();

		// Capture a sub-region and verify the inspector docks cleanly beside the stage
		await pasteTestImage(320, 200, 'docked.png');
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();

		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const centerX = stageRect.left + stageRect.width / 2;
		const centerY = stageRect.top + stageRect.height / 2;
		await dragCapture(centerX - 100, centerY - 60, centerX + 100, centerY + 60, 61);

		await expect.poll(() => document.querySelector('.popover.docked')).not.toBeNull();
		const separator = page.getByRole('separator', { name: 'Resize inspector panel' });
		await expect.element(separator).toBeVisible();
		const widthBefore = Number(separator.element().getAttribute('aria-valuenow'));
		(separator.element() as HTMLElement).focus();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		separator
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		await expect
			.poll(() => Number(separator.element().getAttribute('aria-valuenow')))
			.toBeGreaterThan(widthBefore);

		// Outline tab lists captures and jumps focus back to the capture when clicked
		await page.getByRole('tab', { name: /Outline/ }).click();
		const outlineItem = page.getByRole('button', { name: /\\int/ });
		await expect.element(outlineItem).toBeVisible();
		await outlineItem.click();
		await expect.poll(() => document.querySelector('.popover.docked')).not.toBeNull();

		// Collapsing the inspector exposes .inspector-reopen with visible count leading its accessible name (WCAG 2.5.3)
		await page.getByRole('button', { name: 'Close inspector' }).click();
		const reopenOne = page.getByRole('button', {
			name: '2 items (1 capture, 1 image), open inspector outline'
		});
		await expect.element(reopenOne).toBeVisible();
		expect(reopenOne.element().textContent?.trim()).toBe('2');
		const panPadRect = document.querySelector('.pan-controls')!.getBoundingClientRect();
		const panUpRect = document.querySelector('.pan-up')!.getBoundingClientRect();
		const panDownRect = document.querySelector('.pan-down')!.getBoundingClientRect();
		const panLeftRect = document.querySelector('.pan-left')!.getBoundingClientRect();
		const panRightRect = document.querySelector('.pan-right')!.getBoundingClientRect();
		expect(Math.round(panUpRect.top - panPadRect.top)).toBe(
			Math.round(panPadRect.bottom - panDownRect.bottom)
		);
		expect(Math.round(panLeftRect.left - panPadRect.left)).toBe(
			Math.round(panPadRect.right - panRightRect.right)
		);

		const reopenStageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const reopenRect = reopenOne.element().getBoundingClientRect();
		expect(reopenRect.top - reopenStageRect.top).toBeGreaterThanOrEqual(10);
		expect(reopenStageRect.right - reopenRect.right).toBeGreaterThanOrEqual(10);

		// Adding a second capture and collapsing updates to plural accessible name
		await dragCapture(centerX + 20, centerY - 40, centerX + 90, centerY + 40, 65);
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);
		await page.getByRole('button', { name: 'Close inspector' }).click();
		const reopenTwo = page.getByRole('button', {
			name: '3 items (2 captures, 1 image), open inspector outline'
		});
		await expect.element(reopenTwo).toBeVisible();
		expect(reopenTwo.element().textContent?.trim()).toBe('3');

		// ModeGuide footer is collapsible and exposes aria-expanded + aria-controls
		const modeGuide = document.querySelector('.mode-guide')!;
		const hideShortcutsBtn = page.getByRole('button', { name: 'Hide mode shortcuts' });
		const guideItems = modeGuide.querySelector('.guide-items')!;
		expect(guideItems.id).toBeTruthy();
		await expect.element(hideShortcutsBtn).toHaveAttribute('aria-expanded', 'true');
		await expect.element(hideShortcutsBtn).toHaveAttribute('aria-controls', guideItems.id);
		await hideShortcutsBtn.click();
		expect(modeGuide.classList.contains('collapsed')).toBe(true);
		const showShortcutsBtn = page.getByRole('button', { name: 'Keys: show mode shortcuts' });
		await expect.element(showShortcutsBtn).toHaveAttribute('aria-expanded', 'false');
		await expect.element(showShortcutsBtn).toHaveAttribute('aria-controls', guideItems.id);
		await showShortcutsBtn.click();
		expect(modeGuide.classList.contains('collapsed')).toBe(false);
		await expect.element(hideShortcutsBtn).toHaveAttribute('aria-expanded', 'true');
	});

	it('persists screenshot captures and edited LaTeX across remounts', async () => {
		await page.viewport(1280, 800);
		const first = await render(Page);

		await pasteTestImage(180, 110, 'persist.png');
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();

		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const centerX = stageRect.left + stageRect.width / 2;
		const centerY = stageRect.top + stageRect.height / 2;
		await dragCapture(centerX - 70, centerY - 40, centerX + 70, centerY + 40, 62);

		const textarea = page.getByRole('textbox', { name: 'LaTeX source for capture 1' });
		await expect.element(textarea).toBeVisible();
		await expect.poll(() => (textarea.element() as HTMLTextAreaElement).value).toContain('\\int');

		await textarea.fill('E = mc^2');

		// Wait for the 350ms debounced IndexedDB save to flush
		await new Promise((resolve) => setTimeout(resolve, 500));
		await first.unmount();

		await render(Page);

		// Restored capture tab appears closed by default; open it and verify edited LaTeX survived
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);
		await page.getByRole('button', { name: 'Open capture 1 formula' }).click();
		const restoredTextarea = page.getByRole('textbox', { name: 'LaTeX source for capture 1' });
		await expect.element(restoredTextarea).toHaveValue('E = mc^2');
	});

	it('clears all saved browser data (IndexedDB, settings, theme, sidebar) on confirmation', async () => {
		await page.viewport(1280, 800);
		await render(LiveAnnouncer);
		await render(Toast);
		const first = await render(Page);

		// Populate settings, theme, sidebar width, mode guide, and a persisted screenshot capture
		await page.getByRole('button', { name: 'Collapse sidebar' }).click();
		await page.getByRole('button', { name: 'Theme: System' }).click();
		await page.getByRole('button', { name: 'Capture' }).click();
		await page.getByRole('button', { name: 'Hide mode shortcuts' }).click();
		expect(document.querySelector('.mode-guide')!.classList.contains('collapsed')).toBe(true);
		expect(localStorage.getItem('deriv:mode-guide-collapsed:v1')).toBe('1');

		await pasteTestImage(140, 90, 'wipe.png');
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();

		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const centerX = stageRect.left + stageRect.width / 2;
		const centerY = stageRect.top + stageRect.height / 2;
		await dragCapture(centerX - 50, centerY - 30, centerX + 50, centerY + 30, 63);

		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);
		await new Promise((resolve) => setTimeout(resolve, 450));

		// Trigger "Clear all data" from Settings and confirm
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('button', { name: 'Clear all data' }).click();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'Clear all browser data?' }))
			.toBeVisible();
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /Clear all data/ })
			.click();

		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(0);
		await expect
			.element(page.getByRole('status'))
			.toHaveTextContent('Cleared all saved browser data');
		expect(localStorage.getItem('deriv:ocr-settings:v1')).toBeNull();
		expect(localStorage.getItem('deriv:theme:v1')).toBeNull();
		expect(localStorage.getItem('deriv:sidebar-thin:v1')).toBeNull();
		expect(localStorage.getItem('deriv:mode-guide-collapsed:v1')).toBeNull();
		expect(document.querySelector('.workspace')!.classList.contains('sidebar-thin')).toBe(false);
		expect(document.querySelector('.mode-guide')!.classList.contains('collapsed')).toBe(false);

		// Remounting confirms IndexedDB was wiped
		await first.unmount();
		await render(Page);
		await new Promise((resolve) => setTimeout(resolve, 150));
		expect(document.querySelectorAll('.capture-tab').length).toBe(0);
	});

	it('exposes skip link, h1, labeled main/canvas, clean landmarks, and mobile mode announcements', async () => {
		await page.viewport(390, 844);
		await render(LiveAnnouncer);
		await render(Page);

		// Single level-one heading inside <main id="workspace-main"> and skip link targeting #workspace-main
		const mainHeading = page.getByRole('heading', { level: 1, name: 'Deriv math workspace' });
		await expect.element(mainHeading).toBeInTheDocument();
		expect(document.querySelectorAll('h1')).toHaveLength(1);
		const skipLink = page.getByRole('link', { name: 'Skip to main canvas' });
		await expect.element(skipLink).toHaveAttribute('href', '#workspace-main');

		const main = page.getByRole('main', { name: 'Math canvas workspace' });
		await expect.element(main).toHaveAttribute('id', 'workspace-main');
		await expect.element(main).toHaveAttribute('tabindex', '-1');
		expect(main.element().contains(mainHeading.element())).toBe(true);
		expect(main.element().querySelector('footer')).toBeNull();

		// Canvas has role="application", aria-roledescription, dynamic label, and visible outline on :focus-visible
		const canvas = page.getByRole('application', { name: /Math scratchpad canvas/i });
		await expect.element(canvas).toBeInTheDocument();
		await expect.element(canvas).toHaveAttribute('aria-roledescription', 'interactive math canvas');
		// Trigger keyboard focus-visible state on <canvas>
		(main.element() as HTMLElement).focus();
		await userEvent.tab();
		expect(document.activeElement).toBe(canvas.element());
		const canvasStyle = getComputedStyle(canvas.element());
		expect(canvasStyle.outlineStyle).toBe('solid');
		expect(canvasStyle.outlineWidth).toBe('2px');
		expect(canvasStyle.outlineOffset).toBe('-2px');

		// ModeGuide stays hidden in write mode, renders without aria-live in capture mode, and announces mode changes on mobile
		expect(document.querySelector('.mode-guide')).toBeNull();
		await page.getByRole('button', { name: 'Capture' }).click();
		await expect.poll(() => document.querySelector('.mode-guide')).not.toBeNull();
		expect(document.querySelector('.mode-guide')!.hasAttribute('aria-live')).toBe(false);
		await page.getByRole('button', { name: 'Erase' }).click();
		await expect.poll(() => announcer.politeMessage).toBe('Erase mode');
		await expect.element(page.getByRole('status')).toHaveTextContent('Erase mode');
		expect(document.querySelector('.mode-guide')).toBeNull();
	});

	it('enforces >= 24px target sizes on mobile stroke and sample buttons and aligns accessible names', async () => {
		await page.viewport(375, 812);
		await render(Page);

		// Accessible names align with visible labels (WCAG 2.5.3)
		await expect.element(page.getByRole('link', { name: 'Simple mode' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Integral — insert Gaussian integral sample' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Matrix — insert 2×2 determinant sample' }))
			.toBeVisible();

		// Shortcut badges render via data-shortcut without polluting button text nodes
		const shortcuts = Array.from(document.querySelectorAll('.tool-rail kbd.btn-shortcut'));
		expect(shortcuts.length).toBeGreaterThanOrEqual(10);
		for (const kbd of shortcuts) {
			expect(kbd.textContent?.trim()).toBe('');
			expect(kbd.getAttribute('data-shortcut')).toBeTruthy();
		}

		// Mobile 375x812 and 320x568 target size >= 24x24px with zero horizontal overflow (WCAG 2.5.8)
		for (const [width, height] of [
			[375, 812],
			[320, 568]
		] as const) {
			await page.viewport(width, height);
			expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);

			for (const label of ['S', 'M', 'L']) {
				const rect = page
					.getByRole('button', { name: label, exact: true })
					.element()
					.getBoundingClientRect();
				expect(rect.width).toBeGreaterThanOrEqual(24);
				expect(rect.height).toBeGreaterThanOrEqual(24);
			}

			const sampleButtons = Array.from(document.querySelectorAll('.sample-dock-btn'));
			expect(sampleButtons.length).toBeGreaterThan(0);
			for (const btn of sampleButtons) {
				const rect = btn.getBoundingClientRect();
				expect(rect.width).toBeGreaterThanOrEqual(24);
				expect(rect.height).toBeGreaterThanOrEqual(24);
			}
		}
	});

	it('coordinates Escape priority between workspace modes/overlays and visible toasts on /', async () => {
		await page.viewport(1280, 800);
		const sharedRegistry = createFocusRegistry();
		const ctx = new Map([[FOCUS_REGISTRY_CONTEXT_KEY, sharedRegistry]]);
		await render(LiveAnnouncer);
		await render(Toast, { context: ctx });
		await render(Page, { context: ctx });

		const writeBtn = page.getByRole('button', { name: 'Write' }).element() as HTMLButtonElement;
		writeBtn.focus();

		// 1. Idle canvas + persistent error toast -> Escape dismisses toast and preserves focus
		showToast('Idle canvas error', { tone: 'error' });
		flushSync();
		expect(document.querySelector('.toast')).not.toBeNull();
		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(toastStore.message).toBeNull();
		expect(document.activeElement).toBe(writeBtn);

		// 2. Settings drawer + error toast -> first Escape closes settings, second dismisses toast
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await expect
			.element(page.getByRole('heading', { level: 2, name: 'OCR Settings' }))
			.toBeVisible();
		showToast('Settings open error', { tone: 'error' });
		flushSync();
		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(document.querySelector('#ocr-settings-panel')).toBeNull();
		expect(toastStore.message).toBe('Settings open error');
		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(toastStore.message).toBeNull();

		// 3. Closed capture group + error toast -> Escape dismisses toast instead of re-opening hidden popovers
		await pasteTestImage(220, 120, 'esc-coord.png');
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();
		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const centerX = stageRect.left + stageRect.width / 2;
		const centerY = stageRect.top + stageRect.height / 2;
		await dragCapture(centerX - 60, centerY - 30, centerX + 60, centerY + 30, 81);
		await expect.poll(() => document.querySelectorAll('.popover').length).toBeGreaterThan(0);

		// Open toast while capture popover is open: first Escape closes capture popover, second dismisses toast
		showToast('Capture overlay error', { tone: 'error' });
		flushSync();
		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(document.querySelectorAll('.popover').length).toBe(0);
		expect(toastStore.message).toBe('Capture overlay error');

		await userEvent.keyboard('{Escape}');
		flushSync();
		expect(toastStore.message).toBeNull();
		expect(document.querySelectorAll('.popover').length).toBe(0);
	});
});
