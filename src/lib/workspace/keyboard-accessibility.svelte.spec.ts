import { page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import {
	getSharedOcrSettingsStore,
	resetSharedOcrSettingsStore
} from '#lib/ocr/settings.svelte.ts';
import { createFakeOcrProvider } from '#lib/ocr/test-helpers.ts';
import { workspacePreferences } from '#lib/workspace/preferences.svelte.ts';
import { clearCanvasState } from '#lib/workspace/storage.ts';
import { dragCaptureBox as dispatchCaptureBox } from './test-helpers.ts';
import '#lib/styles/index.css';
import AppPage from '../../routes/+page.svelte';

function drawStroke(x1: number, y1: number, x2: number, y2: number, pointerId = 10) {
	const canvasEl = document.querySelector('canvas')!;
	canvasEl.dispatchEvent(
		new PointerEvent('pointerdown', {
			clientX: x1,
			clientY: y1,
			button: 0,
			pointerId,
			bubbles: true
		})
	);
	canvasEl.dispatchEvent(
		new PointerEvent('pointermove', {
			clientX: x2,
			clientY: y2,
			button: 0,
			pointerId,
			bubbles: true
		})
	);
	canvasEl.dispatchEvent(
		new PointerEvent('pointerup', {
			clientX: x2,
			clientY: y2,
			button: 0,
			pointerId,
			bubbles: true
		})
	);
}

async function dragCaptureBox(x1: number, y1: number, x2: number, y2: number, pointerId = 50) {
	await page.getByRole('button', { name: 'Capture' }).click();
	dispatchCaptureBox(document.querySelector('canvas')!, x1, y1, x2, y2, pointerId);
}

describe('Workspace keyboard accessibility', () => {
	beforeEach(async () => {
		localStorage.clear();
		workspacePreferences.clear();
		await clearCanvasState();
		resetSharedOcrSettingsStore();
		getSharedOcrSettingsStore({
			providerLoaders: {
				'onnx-worker': () => Promise.resolve(createFakeOcrProvider())
			}
		});
	});

	it('does not intercept Space on focused buttons and blocks shortcuts while ConfirmDialog is open', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		const eraseBtn = page.getByRole('button', { name: 'Erase' });
		const canvasEl = document.querySelector('canvas')!;
		(eraseBtn.element() as HTMLButtonElement).focus();

		const spaceEvent = new KeyboardEvent('keydown', {
			key: ' ',
			code: 'Space',
			bubbles: true,
			cancelable: true
		});
		eraseBtn.element().dispatchEvent(spaceEvent);
		expect(spaceEvent.defaultPrevented).toBe(false);
		expect(canvasEl.classList.contains('pan-cursor')).toBe(false);

		// Draw a stroke, open Clear Canvas ConfirmDialog, and verify background shortcuts do not run
		drawStroke(360, 220, 440, 260, 1);
		await page.getByRole('button', { name: 'Clear' }).click();
		await expect.element(page.getByRole('dialog')).toBeVisible();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true }));
		await expect.element(eraseBtn).not.toHaveClass('active');

		window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
		expect(canvasEl.classList.contains('pan-cursor')).toBe(false);
	});

	it('toggles single-character shortcuts in settings, persists across reload, and resets on clear all data', async () => {
		await page.viewport(1280, 800);
		const first = await render(AppPage);

		const singleKeyButtons: ReadonlyArray<readonly [name: string, shortcut: string]> = [
			['Select', 'S'],
			['Write', 'W'],
			['Erase', 'E'],
			['Capture', 'C'],
			['Clear', 'X'],
			['Center on content', 'F'],
			['Zoom out', '-'],
			['100% reset zoom', '0'],
			['Zoom in', '+ ='],
			['Collapse sidebar', '[']
		];
		const modifierButtons: ReadonlyArray<readonly [name: string, shortcut: string]> = [
			['Undo', 'Control+Z'],
			['Redo', 'Control+Y Control+Shift+Z'],
			['Delete selected', 'Delete']
		];

		// Enabled by default: single-key and modifier aria-keyshortcuts are present
		for (const [name, shortcut] of [...singleKeyButtons, ...modifierButtons]) {
			await expect
				.element(page.getByRole('button', { name, exact: true }))
				.toHaveAttribute('aria-keyshortcuts', shortcut);
		}

		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		const shortcutSwitch = page.getByRole('switch', { name: /single-key shortcuts/i });
		await expect.element(shortcutSwitch).toHaveAttribute('aria-checked', 'true');

		await shortcutSwitch.click();
		await expect.element(shortcutSwitch).toHaveAttribute('aria-checked', 'false');
		await page.getByRole('button', { name: 'Close settings' }).click();

		// Single-key aria-keyshortcuts are omitted while modifier shortcuts stay intact
		for (const [name] of singleKeyButtons) {
			expect(
				page.getByRole('button', { name, exact: true }).element().hasAttribute('aria-keyshortcuts')
			).toBe(false);
		}
		for (const [name, shortcut] of modifierButtons) {
			await expect
				.element(page.getByRole('button', { name, exact: true }))
				.toHaveAttribute('aria-keyshortcuts', shortcut);
		}

		// Single-character shortcuts should now be ignored
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true }));
		await expect.element(page.getByRole('button', { name: 'Write' })).toHaveClass('active');

		// Reload (remount) and confirm preference persisted
		await first.unmount();
		await render(AppPage);
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await expect
			.element(page.getByRole('switch', { name: /single-key shortcuts/i }))
			.toHaveAttribute('aria-checked', 'false');

		// Clear all browser data resets single-key shortcuts back to enabled and restores aria-keyshortcuts
		await page.getByRole('button', { name: 'Clear all data' }).click();
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /Clear all data/i })
			.click();
		for (const [name, shortcut] of singleKeyButtons) {
			await expect
				.element(page.getByRole('button', { name, exact: true }))
				.toHaveAttribute('aria-keyshortcuts', shortcut);
		}
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await expect
			.element(page.getByRole('switch', { name: /single-key shortcuts/i }))
			.toHaveAttribute('aria-checked', 'true');
	});

	it('supports keyboard/click move, canvas pan controls, scrollable math, and roving tabs/radios', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		// Verify BYOK roving radiogroup first
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		const providerSelect = page.getByRole('combobox', { name: 'Default OCR provider' });
		await providerSelect.selectOptions('byok');
		const geminiRadio = page.getByRole('radio', { name: 'Google Gemini' });
		const openaiRadio = page.getByRole('radio', { name: 'OpenAI' });
		await expect.element(geminiRadio).toHaveAttribute('tabindex', '0');
		await expect.element(openaiRadio).toHaveAttribute('tabindex', '-1');
		(geminiRadio.element() as HTMLElement).focus();
		geminiRadio
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		await expect.element(openaiRadio).toHaveAttribute('aria-checked', 'true');
		expect(document.activeElement).toBe(openaiRadio.element());

		await providerSelect.selectOptions('onnx-worker');
		await page.getByRole('button', { name: 'Close settings' }).click();

		// Draw two strokes and capture them
		drawStroke(360, 220, 440, 260, 11);
		drawStroke(620, 220, 700, 260, 12);
		await dragCaptureBox(340, 200, 460, 280, 51);
		await dragCaptureBox(600, 200, 720, 280, 52);

		// Wait for OCR to settle and auto-open both captures in InspectorPanel
		await expect
			.element(page.getByRole('button', { name: 'Close capture 1 formula' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Close capture 2 formula' }))
			.toBeVisible();

		const inspectorTab = page.getByRole('tab', { name: 'Inspector' });
		const outlineTab = page.getByRole('tab', { name: /Outline/i });
		const tabpanel = page.getByRole('tabpanel');
		await expect.element(inspectorTab).toHaveAttribute('tabindex', '0');
		await expect.element(outlineTab).toHaveAttribute('tabindex', '-1');
		const panelId = tabpanel.element().id;
		expect(panelId).toBeTruthy();
		await expect.element(inspectorTab).toHaveAttribute('aria-controls', panelId);
		await expect.element(tabpanel).toHaveAttribute('aria-labelledby', inspectorTab.element().id);

		// ScrollableMath in CapturePopover
		await expect
			.element(
				page.getByRole('region', { name: /^Rendered math formula for capture \d+$/ }).first()
			)
			.toHaveAttribute('tabindex', '0');

		// ArrowRight switches Inspector -> Outline tab and updates aria-labelledby
		(inspectorTab.element() as HTMLElement).focus();
		inspectorTab
			.element()
			.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		await expect.element(outlineTab).toHaveAttribute('aria-selected', 'true');
		await expect.element(tabpanel).toHaveAttribute('aria-labelledby', outlineTab.element().id);
		expect(document.activeElement).toBe(outlineTab.element());

		// Inline Move mode via click + directional button + undo
		const moveBtns = page.getByRole('button', { name: 'Move capture 1' });
		const firstTabAnchor = moveBtns.first().element().closest('.capture-tab-anchor') as HTMLElement;
		const leftBefore = firstTabAnchor.getBoundingClientRect().left;
		await moveBtns.first().click();
		await expect
			.element(page.getByRole('group', { name: 'Move capture 1 controls' }))
			.toBeVisible();
		await page.getByRole('button', { name: 'Move capture 1 right' }).click();
		expect(firstTabAnchor.getBoundingClientRect().left).toBeGreaterThan(leftBefore);
		await page.getByRole('button', { name: 'Done moving capture 1' }).click();

		// Undo reverts the nudge
		await page.getByRole('button', { name: 'Undo' }).click();
		expect(Math.round(firstTabAnchor.getBoundingClientRect().left)).toBe(Math.round(leftBefore));

		// Canvas focusable + Arrow-key panning + pan button cluster
		const canvasEl = document.querySelector('canvas')!;
		expect(canvasEl.getAttribute('tabindex')).toBe('0');
		const leftBeforePan = firstTabAnchor.getBoundingClientRect().left;
		canvasEl.focus();
		canvasEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		await expect
			.poll(() => firstTabAnchor.getBoundingClientRect().left)
			.toBeLessThan(leftBeforePan);

		await page.getByRole('button', { name: 'Reset canvas view' }).click();
		await expect
			.poll(() => Math.round(firstTabAnchor.getBoundingClientRect().left))
			.toBe(Math.round(leftBeforePan));
	});

	it('captures selected sample image and supports draft capture box move, resize, commit, and cancel', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		// Click a sample image, then enter capture mode and activate Capture selected
		await page.getByRole('button', { name: /Integral — insert/i }).click();
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();

		await page.getByRole('button', { name: 'Capture' }).click();
		const captureSelectedBtn = page.getByRole('button', { name: 'Capture selected' });
		await expect.element(captureSelectedBtn).toBeVisible();
		await captureSelectedBtn.click();

		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);

		// Draw a stroke near the center of the canvas, then open draft capture box with no image selected
		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const cx = stageRect.left + stageRect.width / 2;
		const cy = stageRect.top + stageRect.height / 2;
		await page.getByRole('button', { name: 'Write' }).click();
		drawStroke(cx - 30, cy - 10, cx + 30, cy + 10, 21);

		await page.getByRole('button', { name: 'Capture' }).click();
		await page.getByRole('button', { name: 'Capture region' }).click();

		const draftPanel = page.getByRole('group', { name: 'Draft capture box controls' });
		await expect.element(draftPanel).toBeVisible();

		// Verify >= 24x24px target size on draft controls (WCAG 2.5.8)
		for (const btn of draftPanel.element().querySelectorAll('button')) {
			const rect = btn.getBoundingClientRect();
			expect(rect.width).toBeGreaterThanOrEqual(24);
			expect(rect.height).toBeGreaterThanOrEqual(24);
		}

		// Move and resize with single-pointer buttons, then commit via Run OCR
		await page.getByRole('button', { name: 'Move capture box right' }).click();
		await page.getByRole('button', { name: 'Wider capture box' }).click();
		await page.getByRole('button', { name: 'Run OCR on capture box' }).click();

		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);

		// Trigger draft box via focused-canvas Enter even with singleKeyShortcuts disabled, then cancel with Escape
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('switch', { name: /single-key shortcuts/i }).click();
		await page.getByRole('button', { name: 'Close settings' }).click();

		const canvasEl = document.querySelector('canvas')!;
		canvasEl.focus();
		canvasEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await expect.element(draftPanel).toBeVisible();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await expect.element(draftPanel).not.toBeInTheDocument();
	});

	it('supports toolbar and keyboard zoom controls, disables at limits, and respects singleKeyShortcuts', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		const zoomInBtn = page.getByRole('button', { name: 'Zoom in' });
		const zoomOutBtn = page.getByRole('button', { name: 'Zoom out' });
		await expect.element(zoomInBtn).toBeVisible();
		await expect.element(zoomOutBtn).toBeVisible();

		// Verify >= 24x24px target size on zoom buttons (WCAG 2.5.8)
		expect(zoomInBtn.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
		expect(zoomInBtn.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(24);
		expect(zoomOutBtn.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
		expect(zoomOutBtn.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(24);

		// Toolbar Zoom in / Zoom out
		await zoomInBtn.click();
		await expect.element(page.getByRole('button', { name: '125% reset zoom' })).toBeVisible();
		await zoomOutBtn.click();
		await expect.element(page.getByRole('button', { name: '100% reset zoom' })).toBeVisible();

		// Keyboard +, =, - zoom
		window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', shiftKey: true, bubbles: true }));
		await expect.element(page.getByRole('button', { name: '125% reset zoom' })).toBeVisible();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true }));
		await expect.element(page.getByRole('button', { name: '156% reset zoom' })).toBeVisible();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));
		await expect.element(page.getByRole('button', { name: '125% reset zoom' })).toBeVisible();

		// Disable singleKeyShortcuts: keyboard +/- ignored, toolbar zoom buttons still work
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('switch', { name: /single-key shortcuts/i }).click();
		await page.getByRole('button', { name: 'Close settings' }).click();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', shiftKey: true, bubbles: true }));
		await expect.element(page.getByRole('button', { name: '125% reset zoom' })).toBeVisible();

		// Zoom in to 800% limit disables Zoom in button
		for (let i = 0; i < 12; i++) {
			if ((zoomInBtn.element() as HTMLButtonElement).disabled) break;
			await zoomInBtn.click();
		}
		await expect.element(page.getByRole('button', { name: '800% reset zoom' })).toBeVisible();
		await expect.element(zoomInBtn).toBeDisabled();

		// Zoom out to 10% limit disables Zoom out button
		await page.getByRole('button', { name: '800% reset zoom' }).click();
		for (let i = 0; i < 15; i++) {
			if ((zoomOutBtn.element() as HTMLButtonElement).disabled) break;
			await zoomOutBtn.click();
		}
		await expect.element(page.getByRole('button', { name: '10% reset zoom' })).toBeVisible();
		await expect.element(zoomOutBtn).toBeDisabled();
	});

	it('restores focus without dropping to document.body across DraftCaptureControls, ModeGuide, InspectorPanel, and CaptureTabBar', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const cx = stageRect.left + stageRect.width / 2;
		const cy = stageRect.top + stageRect.height / 2;
		const canvasEl = document.querySelector('canvas')!;

		// Draw two separated strokes so draft capture boxes do not overlap
		drawStroke(cx - 180, cy - 10, cx - 100, cy + 10, 61);
		drawStroke(cx + 100, cy - 10, cx + 180, cy + 10, 62);

		await page.getByRole('button', { name: 'Capture' }).click();

		// 1. ModeGuide toggle ("Capture region" -> "Run OCR") preserves focus on .guide-action
		const captureRegionBtn = page.getByRole('button', { name: 'Capture region' });
		await captureRegionBtn.click();
		const draftPanel = page.getByRole('group', { name: 'Draft capture box controls' });
		await expect.element(draftPanel).toBeVisible();
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('.mode-guide .guide-action'));
		expect(document.activeElement).not.toBe(document.body);

		// ModeGuide collapse toggle keeps focus on .guide-toggle
		const hideShortcutsBtn = page.getByRole('button', { name: 'Hide mode shortcuts' });
		await hideShortcutsBtn.click();
		expect(document.activeElement).toBe(document.querySelector('.mode-guide .guide-toggle'));
		await page.getByRole('button', { name: 'Keys: show mode shortcuts' }).click();
		expect(document.activeElement).toBe(document.querySelector('.mode-guide .guide-toggle'));

		// 2. DraftCaptureControls "Cancel" button moves focus to <canvas> (never document.body)
		await page.getByRole('button', { name: 'Cancel draft capture box' }).click();
		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.activeElement).toBe(canvasEl);

		// 3. DraftCaptureControls Escape shortcut moves focus to <canvas>
		await page.getByRole('button', { name: 'Capture region' }).click();
		await expect.element(draftPanel).toBeVisible();
		const nudgeRightBtn = page.getByRole('button', { name: 'Move capture box right' });
		(nudgeRightBtn.element() as HTMLElement).focus();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.activeElement).toBe(canvasEl);

		// 4. DraftCaptureControls "Run OCR" button moves focus to the new capture tab control
		await page.getByRole('button', { name: 'Capture region' }).click();
		await expect.element(draftPanel).toBeVisible();
		for (let i = 0; i < 6; i++) {
			await page.getByRole('button', { name: 'Move capture box left' }).click();
		}
		await page.getByRole('button', { name: 'Run OCR on capture box' }).click();
		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('.capture-tab .toggle-capture-btn'));

		// 5. DraftCaptureControls Enter shortcut commits and moves focus to the new capture tab
		await page.getByRole('button', { name: 'Capture region' }).click();
		await expect.element(draftPanel).toBeVisible();
		for (let i = 0; i < 6; i++) {
			await page.getByRole('button', { name: 'Move capture box right' }).click();
		}
		const runOcrDraftBtn = page.getByRole('button', { name: 'Run OCR on capture box' });
		(runOcrDraftBtn.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);
		await expect.poll(() => document.activeElement).not.toBe(document.body);
		expect(document.activeElement?.classList.contains('toggle-capture-btn')).toBe(true);
	});

	it('supports keyboard and single-pointer selection, move mode, outline jump, and deletion for imported images', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		// Import a sample image on Canvas Mode
		await page.getByRole('button', { name: /Integral — insert/i }).click();
		const imageActions = page.getByRole('group', { name: 'Image 1 actions' });
		await expect.element(imageActions).toBeVisible();

		// Verify >= 24x24px target size on image action bar buttons (WCAG 2.5.8)
		for (const btn of imageActions.element().querySelectorAll('button')) {
			const rect = btn.getBoundingClientRect();
			expect(rect.width).toBeGreaterThanOrEqual(24);
			expect(rect.height).toBeGreaterThanOrEqual(24);
		}

		// Deselect via Escape, then verify keyboard user can re-select via Inspector Outline
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		const deleteSelectedBtn = page.getByRole('button', { name: 'Delete selected' });
		await expect.element(deleteSelectedBtn).toBeDisabled();

		await page.getByRole('button', { name: '1 image, open inspector outline' }).click();
		const outlineImageBtn = page.getByRole('button', { name: /^Image 1\b/ });
		await expect.element(outlineImageBtn).toBeVisible();
		await outlineImageBtn.click();

		await expect.element(deleteSelectedBtn).toBeEnabled();
		const moveImageBtn = page.getByRole('button', { name: 'Move image 1' });
		await expect.poll(() => document.activeElement).toBe(moveImageBtn.element());

		// Enter Move mode via click, nudge via directional button and ArrowDown key, then Undo
		const rectBefore = moveImageBtn.element().getBoundingClientRect();
		await moveImageBtn.click();
		const movePanel = page.getByRole('group', { name: 'Move image 1 controls' });
		await expect.element(movePanel).toBeVisible();

		for (const btn of movePanel.element().querySelectorAll('button')) {
			const rect = btn.getBoundingClientRect();
			expect(rect.width).toBeGreaterThanOrEqual(24);
			expect(rect.height).toBeGreaterThanOrEqual(24);
		}

		await page.getByRole('button', { name: 'Move image 1 right' }).click();
		expect(moveImageBtn.element().getBoundingClientRect().left).toBeGreaterThan(rectBefore.left);

		const topBeforeKey = moveImageBtn.element().getBoundingClientRect().top;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
		await expect
			.poll(() => moveImageBtn.element().getBoundingClientRect().top)
			.toBeGreaterThan(topBeforeKey);

		await page.getByRole('button', { name: 'Done moving image 1' }).click();
		await expect.element(movePanel).not.toBeInTheDocument();
		await expect.poll(() => document.activeElement).toBe(moveImageBtn.element());

		// Undo reverts both nudges
		await page.getByRole('button', { name: 'Undo' }).click();
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect
			.poll(() => Math.round(moveImageBtn.element().getBoundingClientRect().left))
			.toBe(Math.round(rectBefore.left));

		// Deselect via Escape, re-select via floating Select button, then delete via floating Delete button
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		await expect.element(deleteSelectedBtn).toBeDisabled();

		await page.getByRole('button', { name: 'Select image 1' }).click();
		await expect.element(deleteSelectedBtn).toBeEnabled();

		await page.getByRole('button', { name: 'Delete image 1' }).click();
		await expect.element(imageActions).not.toBeInTheDocument();
		await expect.poll(() => document.activeElement).not.toBe(document.body);
	});

	it('moves focus to the workspace canvas after confirming Clear canvas and Clear all browser data', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		const canvasEl = document.querySelector('canvas')!;

		// Confirming Clear canvas disables the Clear button, so focus must fall back to the canvas
		drawStroke(360, 220, 440, 260, 71);
		const clearBtn = page.getByRole('button', { name: 'Clear' });
		await expect.element(clearBtn).toBeEnabled();
		await clearBtn.click();

		const clearDialog = page.getByRole('dialog', { name: 'Clear canvas?' });
		await expect.element(clearDialog).toBeVisible();
		await clearDialog.getByRole('button', { name: 'Clear canvas' }).click();

		await expect.element(clearDialog).not.toBeInTheDocument();
		await expect.element(clearBtn).toBeDisabled();
		await expect.poll(() => document.activeElement).toBe(canvasEl);
		expect(document.activeElement).not.toBe(document.body);

		// Confirming Clear all browser data closes Settings and unmounts .clear-all-btn
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('button', { name: 'Clear all data' }).click();

		const clearAllDialog = page.getByRole('dialog', { name: 'Clear all browser data?' });
		await expect.element(clearAllDialog).toBeVisible();
		await clearAllDialog.getByRole('button', { name: 'Clear all data' }).click();

		await expect.element(clearAllDialog).not.toBeInTheDocument();
		await expect.poll(() => document.activeElement).toBe(canvasEl);
		expect(document.activeElement).not.toBe(document.body);
	});

	it('keeps native Enter activation and roving arrow keys working while a draft capture box is open', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		// Draw a stroke and open the draft capture box
		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const cx = stageRect.left + stageRect.width / 2;
		const cy = stageRect.top + stageRect.height / 2;
		drawStroke(cx - 40, cy - 10, cx + 40, cy + 10, 81);
		await page.getByRole('button', { name: 'Capture' }).click();
		await page.getByRole('button', { name: 'Capture region' }).click();

		const draftPanel = page.getByRole('group', { name: 'Draft capture box controls' });
		await expect.element(draftPanel).toBeVisible();

		// 1. Enter on ModeGuide Hide collapses shortcuts instead of committing the draft box
		const hideBtn = page.getByRole('button', { name: 'Hide mode shortcuts' });
		(hideBtn.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect
			.element(page.getByRole('button', { name: 'Keys: show mode shortcuts' }))
			.toBeVisible();
		await expect.element(draftPanel).toBeVisible();

		// 2. Enter on Simple mode link triggers native link activation without committing the draft box
		const simpleLink = page
			.getByRole('link', { name: /Simple mode/i })
			.element() as HTMLAnchorElement;
		let simpleLinkClicks = 0;
		const onLinkClick = (e: MouseEvent) => {
			simpleLinkClicks++;
			e.preventDefault();
		};
		simpleLink.addEventListener('click', onLinkClick);
		try {
			simpleLink.focus();
			await userEvent.keyboard('{Enter}');
			expect(simpleLinkClicks).toBe(1);
			await expect.element(draftPanel).toBeVisible();
		} finally {
			simpleLink.removeEventListener('click', onLinkClick);
		}

		// 3. ArrowDown on an open OCR settings radio moves the radio without moving the draft box
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		const radios = page.getByRole('radio');
		const firstRadio = radios.nth(0).element() as HTMLElement;
		const secondRadio = radios.nth(1).element() as HTMLElement;
		const draftAnchor = draftPanel.element().closest('.draft-capture-anchor') as HTMLElement;
		const draftTopBefore = draftAnchor.getBoundingClientRect().top;

		firstRadio.focus();
		await userEvent.keyboard('{ArrowDown}');
		await expect.poll(() => document.activeElement).toBe(secondRadio);
		expect(secondRadio.getAttribute('aria-checked')).toBe('true');
		expect(draftAnchor.getBoundingClientRect().top).toBe(draftTopBefore);
		await expect.element(draftPanel).toBeVisible();

		await page.getByRole('button', { name: 'Close settings' }).click();

		// 4. Enter on Cancel cancels the draft box
		const cancelBtn = page.getByRole('button', { name: 'Cancel draft capture box' });
		(cancelBtn.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(draftPanel).not.toBeInTheDocument();
		expect(document.querySelectorAll('.capture-tab').length).toBe(0);

		// 5. Re-open and verify Enter on Run OCR commits the draft box
		await page.getByRole('button', { name: 'Keys: show mode shortcuts' }).click();
		await page.getByRole('button', { name: 'Capture region' }).click();
		await expect.element(draftPanel).toBeVisible();
		const runOcrBtn = page.getByRole('button', { name: 'Run OCR on capture box' });
		(runOcrBtn.element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(1);
	});
});
