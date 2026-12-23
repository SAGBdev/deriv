import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { clearCanvasState } from '#lib/workspace/storage.ts';
import '#lib/styles/tokens.css';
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

describe('Workspace keyboard accessibility', () => {
	beforeEach(async () => {
		localStorage.clear();
		await clearCanvasState();
	});

	it('does not intercept Space on focused buttons and blocks shortcuts while CameraCaptureModal is open', async () => {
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

		// Open CameraCaptureModal and verify background shortcuts do not run
		await page.getByRole('button', { name: 'Take photo with camera' }).click();
		await expect.element(page.getByRole('dialog')).toBeVisible();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true }));
		await expect.element(eraseBtn).not.toHaveClass('active');

		window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
		expect(canvasEl.classList.contains('pan-cursor')).toBe(false);
	});

	it('toggles single-character shortcuts in settings, persists across reload, and resets on clear all data', async () => {
		await page.viewport(1280, 800);
		const first = await render(AppPage);

		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		const shortcutSwitch = page.getByRole('switch', { name: /single-key shortcuts/i });
		await expect.element(shortcutSwitch).toHaveAttribute('aria-checked', 'true');

		await shortcutSwitch.click();
		await expect.element(shortcutSwitch).toHaveAttribute('aria-checked', 'false');
		await page.getByRole('button', { name: 'Close settings' }).click();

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

		// Clear all browser data resets single-key shortcuts back to enabled
		await page.getByRole('button', { name: 'Clear all data' }).click();
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /Clear all data/i })
			.click();
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await expect
			.element(page.getByRole('switch', { name: /single-key shortcuts/i }))
			.toHaveAttribute('aria-checked', 'true');
	});

	it('supports keyboard/click move, inline link picker, canvas pan controls, scrollable math, and roving tabs/radios', async () => {
		await page.viewport(1280, 800);
		await render(AppPage);

		// Switch to Mock OCR and verify BYOK roving radiogroup first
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

		await providerSelect.selectOptions('mock');
		await page.getByRole('button', { name: 'Close settings' }).click();

		// Draw two strokes and capture them
		drawStroke(360, 220, 440, 260, 11);
		drawStroke(620, 220, 700, 260, 12);
		await dragCaptureBox(340, 200, 460, 280, 51);
		await dragCaptureBox(600, 200, 720, 280, 52);

		// Wait for both Mock OCR runs to settle (onCaptureSettled auto-opens the captures in the inspector)
		await expect
			.poll(
				() =>
					Array.from(
						document.querySelectorAll<HTMLButtonElement>('.capture-tab [aria-label="Re-run OCR"]')
					).filter((btn) => !btn.disabled).length,
				{ timeout: 5000 }
			)
			.toBe(2);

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
			.element(page.getByRole('region', { name: 'Rendered math formula' }).first())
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
		const moveBtns = page.getByRole('button', { name: 'Move capture' });
		const firstTabAnchor = moveBtns.first().element().closest('.capture-tab-anchor') as HTMLElement;
		const leftBefore = firstTabAnchor.getBoundingClientRect().left;
		await moveBtns.first().click();
		await expect.element(page.getByRole('group', { name: 'Move capture controls' })).toBeVisible();
		await page.getByRole('button', { name: 'Move capture right' }).click();
		expect(firstTabAnchor.getBoundingClientRect().left).toBeGreaterThan(leftBefore);
		await page.getByRole('button', { name: 'Finish moving capture' }).click();

		// Undo reverts the nudge
		await page.getByRole('button', { name: 'Undo' }).click();
		expect(Math.round(firstTabAnchor.getBoundingClientRect().left)).toBe(Math.round(leftBefore));

		// Inline Link picker links the two captures without dragging
		const linkBtns = page.getByRole('button', { name: 'Link to another capture' });
		await linkBtns.first().click();
		const linkPicker = page.getByRole('group', { name: 'Select target capture to link' });
		await expect.element(linkPicker).toBeVisible();
		await linkPicker.getByRole('button', { name: /Capture 2/i }).click();
		await expect
			.element(page.getByRole('button', { name: /Toggle joined group of 2 captures/i }))
			.toBeVisible();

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

		// Switch to Mock OCR so capture runs deterministically
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('mock');
		await page.getByRole('button', { name: 'Close settings' }).click();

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

		// Switch to Mock OCR for deterministic capture commits
		await page.getByRole('button', { name: /^OCR settings:/ }).click();
		await page.getByRole('combobox', { name: 'Default OCR provider' }).selectOptions('mock');
		await page.getByRole('button', { name: 'Close settings' }).click();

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
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await expect.element(draftPanel).not.toBeInTheDocument();
		await expect.poll(() => document.querySelectorAll('.capture-tab').length).toBe(2);
		await expect.poll(() => document.activeElement).not.toBe(document.body);
		expect(document.activeElement?.classList.contains('toggle-capture-btn')).toBe(true);

		// 6. InspectorPanel close -> .inspector-reopen, reopen -> active tab in .inspector-tabs
		// Wait for both captures' Mock OCR runs to settle so onCaptureSettled does not reopen
		// the inspector and detach .inspector-reopen mid-click.
		await expect
			.poll(
				() =>
					Array.from(
						document.querySelectorAll<HTMLButtonElement>('.capture-tab [aria-label="Re-run OCR"]')
					).filter((btn) => !btn.disabled).length,
				{ timeout: 5000 }
			)
			.toBe(2);
		await page.getByRole('button', { name: 'Close inspector' }).click();
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('.inspector-reopen'));

		await page.getByRole('button', { name: /open inspector outline/i }).click();
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('.inspector-tabs [role="tab"][aria-selected="true"]'));

		// 7. CaptureTabBar .move-panel Done -> .tab-drag-handle
		const firstMoveBtn = page.getByRole('button', { name: 'Move capture' }).first();
		await firstMoveBtn.click();
		await page.getByRole('button', { name: 'Finish moving capture' }).click();
		await expect.poll(() => document.activeElement).toBe(firstMoveBtn.element());

		// 8. CaptureTabBar .link-panel Cancel & target selection -> .tab-link-handle
		const firstLinkBtn = page.getByRole('button', { name: 'Link to another capture' }).first();
		await firstLinkBtn.click();
		await page.getByRole('button', { name: 'Cancel linking' }).click();
		await expect.poll(() => document.activeElement).toBe(firstLinkBtn.element());

		await firstLinkBtn.click();
		const linkPicker = page.getByRole('group', { name: 'Select target capture to link' });
		await linkPicker.getByRole('button', { name: /Capture 2/i }).click();
		await expect.poll(() => document.activeElement).toBe(firstLinkBtn.element());
	});
});
