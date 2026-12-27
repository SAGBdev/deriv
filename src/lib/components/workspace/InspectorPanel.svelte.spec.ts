import { page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import { formatAllForLlm } from '#lib/latex/format.ts';
import { getSharedOcrContext, resetSharedOcrContext } from '#lib/ocr/runtime.svelte.ts';
import '#lib/styles/index.css';
import { resetToast, toastStore } from '#lib/ui/toast.svelte.ts';
import { createTestCaptureGroup, createTestImage } from '#lib/workspace/test-helpers.ts';
import type { CanvasImage, CaptureGroup } from '#lib/workspace/types.ts';
import type { InspectorController } from './contracts.ts';
import InspectorPanel from './InspectorPanel.svelte';

function createMockController(
	captureGroups: CaptureGroup[] = [],
	images: CanvasImage[] = []
): InspectorController {
	return {
		images,
		captureGroups,
		openCaptureSet: new Set(captureGroups.map((g) => g.id)),
		copiedCaptureId: null,
		selectedCaptureSet: new Set<string>(),
		selectedImageSet: new Set<string>(),
		closePopover: vi.fn(),
		focusCapture: vi.fn(),
		focusImage: vi.fn(),
		updateCaptureLatex: vi.fn(),
		rerunCaptureGroup: vi.fn(),
		setCaptureModelOverride: vi.fn(),
		handlePopoverDblClick: vi.fn(),
		copyForLlm: vi.fn().mockResolvedValue(undefined),
		deleteCaptureGroup: vi.fn(),
		reorderCapture: vi.fn().mockReturnValue(false),
		copyAllForLlm: vi.fn().mockResolvedValue(true)
	};
}

function makeOpenCapture(id = 'cap-1'): CaptureGroup {
	return createTestCaptureGroup(id, 0, 0, { width: 120, height: 60, latex: 'x^2' });
}

describe('InspectorPanel', () => {
	beforeEach(() => {
		localStorage.clear();
		resetSharedOcrContext();
		resetToast();
	});

	it('steps inspector width by 40px on desktop and uses aria-disabled without losing focus at bounds', async () => {
		await page.viewport(1280, 800);
		const onResize = vi.fn();
		const controller = createMockController([makeOpenCapture()]);
		const ocr = getSharedOcrContext();

		const view = await render(InspectorPanel, {
			controller,
			ocr,
			settingsOpen: false,
			width: 360,
			onResize,
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		const widenBtn = page.getByRole('button', { name: 'Widen inspector' });
		const narrowBtn = page.getByRole('button', { name: 'Narrow inspector' });
		await expect.element(widenBtn).toBeVisible();
		await expect.element(narrowBtn).toBeVisible();
		await expect.element(widenBtn).toHaveAttribute('aria-disabled', 'false');
		await expect.element(narrowBtn).toHaveAttribute('aria-disabled', 'false');

		// 26px × 26px hit targets
		const widenRect = widenBtn.element().getBoundingClientRect();
		expect(Math.round(widenRect.width)).toBe(26);
		expect(Math.round(widenRect.height)).toBe(26);

		await widenBtn.click();
		expect(onResize).toHaveBeenLastCalledWith(400);

		await narrowBtn.click();
		expect(onResize).toHaveBeenLastCalledWith(320);

		// At MAX_WIDTH (560): aria-disabled="true", not native disabled, retains focus, no-op on click
		onResize.mockClear();
		await view.rerender({
			controller,
			ocr,
			settingsOpen: false,
			width: 560,
			onResize,
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await expect.element(widenBtn).toHaveAttribute('aria-disabled', 'true');
		expect((widenBtn.element() as HTMLButtonElement).disabled).toBe(false);
		(widenBtn.element() as HTMLButtonElement).focus();
		expect(document.activeElement).toBe(widenBtn.element());
		(widenBtn.element() as HTMLButtonElement).click();
		expect(onResize).not.toHaveBeenCalled();

		// At MIN_WIDTH (280): aria-disabled="true", not native disabled, retains focus, no-op on click
		await view.rerender({
			controller,
			ocr,
			settingsOpen: false,
			width: 280,
			onResize,
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await expect.element(narrowBtn).toHaveAttribute('aria-disabled', 'true');
		expect((narrowBtn.element() as HTMLButtonElement).disabled).toBe(false);
		(narrowBtn.element() as HTMLButtonElement).focus();
		expect(document.activeElement).toBe(narrowBtn.element());
		(narrowBtn.element() as HTMLButtonElement).click();
		expect(onResize).not.toHaveBeenCalled();
	});

	it('passes resize buttons into docked OcrSettingsPanel header without stealing initial focus', async () => {
		await page.viewport(1280, 800);
		const onResize = vi.fn();
		const controller = createMockController();
		const ocr = getSharedOcrContext();

		await render(InspectorPanel, {
			controller,
			ocr,
			settingsOpen: true,
			width: 360,
			onResize,
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		const providerSelect = page.getByRole('combobox', { name: 'Default OCR provider' });
		await expect.element(providerSelect).toBeVisible();
		expect(document.activeElement).toBe(providerSelect.element());

		const widenBtn = page.getByRole('button', { name: 'Widen inspector' });
		const narrowBtn = page.getByRole('button', { name: 'Narrow inspector' });
		await expect.element(widenBtn).toBeVisible();
		await expect.element(narrowBtn).toBeVisible();

		await widenBtn.click();
		expect(onResize).toHaveBeenLastCalledWith(400);
	});

	it('hides resize buttons on mobile viewports (< 48rem)', async () => {
		await page.viewport(390, 844);
		const controller = createMockController([makeOpenCapture()]);
		const ocr = getSharedOcrContext();

		await render(InspectorPanel, {
			controller,
			ocr,
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		const buttons = document.querySelectorAll('.inspector-resize-btn');
		expect(buttons.length).toBe(2);
		for (const btn of buttons) {
			expect(getComputedStyle(btn).display).toBe('none');
		}
	});

	it('hands focus to .inspector-reopen on close and to the active tab on reopen', async () => {
		await page.viewport(1280, 800);
		const capture = makeOpenCapture();
		let openCaptureSet = $state(new Set<string>([capture.id]));
		const baseController = createMockController([capture]);
		const controller: InspectorController = {
			...baseController,
			get openCaptureSet() {
				return openCaptureSet;
			},
			closePopover: vi.fn(() => {
				openCaptureSet = new Set();
			})
		};
		const ocr = getSharedOcrContext();

		await render(InspectorPanel, {
			props: {
				controller,
				ocr,
				settingsOpen: false,
				width: 360,
				onResize: vi.fn(),
				onCloseSettings: vi.fn(),
				onRequestClearAllData: vi.fn()
			},
			context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
		});

		const closeBtn = page.getByRole('button', { name: 'Close inspector' });
		await closeBtn.click();
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('.inspector-reopen'));

		const reopenBtn = page.getByRole('button', { name: /open inspector outline/i });
		await reopenBtn.click();
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('.inspector-tabs [role="tab"][aria-selected="true"]'));
	});

	it('falls back to #workspace-main when closing inspector with no captures', async () => {
		await page.viewport(1280, 800);
		const workspaceMain = document.createElement('main');
		workspaceMain.id = 'workspace-main';
		workspaceMain.tabIndex = -1;
		workspaceMain.style.width = '400px';
		workspaceMain.style.height = '300px';
		document.body.appendChild(workspaceMain);

		try {
			const focusRegistry = createFocusRegistry();
			focusRegistry.register('workspace-main', workspaceMain);
			const capture = makeOpenCapture();
			let captureGroups = $state<CaptureGroup[]>([capture]);
			let openCaptureSet = $state(new Set<string>([capture.id]));
			const baseController = createMockController([capture]);
			const controller: InspectorController = {
				...baseController,
				get captureGroups() {
					return captureGroups;
				},
				get openCaptureSet() {
					return openCaptureSet;
				},
				closePopover: vi.fn(() => {
					captureGroups = [];
					openCaptureSet = new Set();
				})
			};
			const ocr = getSharedOcrContext();

			await render(InspectorPanel, {
				props: {
					controller,
					ocr,
					settingsOpen: false,
					width: 360,
					onResize: vi.fn(),
					onCloseSettings: vi.fn(),
					onRequestClearAllData: vi.fn()
				},
				context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, focusRegistry]])
			});

			await page.getByRole('button', { name: 'Close inspector' }).click();
			await expect.poll(() => document.activeElement).toBe(workspaceMain);
		} finally {
			workspaceMain.remove();
		}
	});

	it('closes open captures on Close inspector and hides empty Inspector tab', async () => {
		await page.viewport(1280, 800);
		const c1 = makeOpenCapture('c1');
		const c2 = makeOpenCapture('c2');
		let openCaptureSet = $state(new Set<string>([c1.id, c2.id]));
		const closePopover = vi.fn(() => {
			openCaptureSet = new Set();
		});
		const baseController = createMockController([c1, c2]);
		const controller: InspectorController = {
			...baseController,
			get openCaptureSet() {
				return openCaptureSet;
			},
			closePopover
		};

		await render(InspectorPanel, {
			controller,
			ocr: getSharedOcrContext(),
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await page.getByRole('button', { name: 'Close inspector' }).click();
		expect(closePopover).toHaveBeenCalledTimes(1);

		await page.getByRole('button', { name: /open inspector outline/i }).click();
		expect(document.querySelectorAll('.inspector-tabs [role="tab"]')).toHaveLength(1);
		expect(document.querySelector('.footer-link')).toBeNull();
	});

	it('sets aria-current="true" on active capture outline button and omits it on inactive items', async () => {
		await page.viewport(1280, 800);
		const c1 = createTestCaptureGroup('c1', 0, 0, { width: 120, height: 60, latex: 'a = 1' });
		const c2 = createTestCaptureGroup('c2', 140, 0, { width: 120, height: 60, latex: 'b = 2' });
		const baseController = createMockController([c1, c2]);
		const controller: InspectorController = {
			...baseController,
			openCaptureSet: new Set([c1.id]),
			selectedCaptureSet: new Set([c2.id])
		};

		await render(InspectorPanel, {
			controller,
			ocr: getSharedOcrContext(),
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await page.getByRole('tab', { name: /Outline/ }).click();

		const activeCaptureBtn = page.getByRole('button', { name: 'b = 2' });
		const inactiveCaptureBtn = page.getByRole('button', { name: 'a = 1' });
		await expect.element(activeCaptureBtn).toHaveAttribute('aria-current', 'true');
		expect(inactiveCaptureBtn.element().hasAttribute('aria-current')).toBe(false);
	});

	it('passes 1-based captureIndex from full captureGroups to docked CapturePopover', async () => {
		await page.viewport(1280, 800);
		const c1 = makeOpenCapture('c1');
		const c2 = makeOpenCapture('c2');
		const baseController = createMockController([c1, c2]);
		// Only the second capture is open — its index must remain 2, not 1
		const captureController: InspectorController = {
			...baseController,
			openCaptureSet: new Set(['c2'])
		};

		await render(InspectorPanel, {
			controller: captureController,
			ocr: getSharedOcrContext(),
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await expect.element(page.getByText('Capture 2', { exact: true })).toBeVisible();
		await expect
			.element(page.getByRole('textbox', { name: 'LaTeX source for capture 2' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('combobox', { name: 'OCR model for capture 2' }))
			.toBeVisible();
	});

	it('lists imported images in the inspector outline and focuses them when activated', async () => {
		await page.viewport(1280, 800);
		const img = createTestImage('img-1', 40, 60, { width: 200, height: 120 });
		const controller = createMockController([], [img]);
		const ocr = getSharedOcrContext();

		await render(InspectorPanel, {
			props: {
				controller,
				ocr,
				settingsOpen: false,
				width: 360,
				onResize: vi.fn(),
				onCloseSettings: vi.fn(),
				onRequestClearAllData: vi.fn()
			},
			context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
		});

		const reopenBtn = page.getByRole('button', { name: '1 image, open inspector outline' });
		await expect.element(reopenBtn).toBeVisible();
		await reopenBtn.click();

		const imageBtn = page.getByRole('button', { name: /Image 1/i });
		await expect.element(imageBtn).toBeVisible();
		await imageBtn.click();

		expect(controller.focusImage).toHaveBeenCalledWith('img-1');
	});

	it('disables Move Up on first and Move Down on last listed capture and preserves focus on reorder', async () => {
		await page.viewport(1280, 800);
		const state = $state({
			captureGroups: [
				createTestCaptureGroup('hidden-before', 0, 0, { latex: 'h_0' }),
				createTestCaptureGroup('c1', 100, 0, { latex: 'a = 1' }),
				createTestCaptureGroup('hidden-mid', 200, 0, { latex: 'h_1' }),
				createTestCaptureGroup('c2', 300, 0, { latex: 'b = 2' }),
				createTestCaptureGroup('hidden-after', 400, 0, { latex: 'h_2' })
			]
		});
		const openIds = new Set(['c1', 'c2']);
		const baseController = createMockController();
		const controller: InspectorController = {
			...baseController,
			get captureGroups() {
				return state.captureGroups;
			},
			openCaptureSet: openIds,
			reorderCapture: vi.fn((captureId: string, direction: 'up' | 'down') => {
				const currentIndex = state.captureGroups.findIndex((g) => g.id === captureId);
				if (currentIndex === -1 || !openIds.has(captureId)) return false;
				const step = direction === 'up' ? -1 : 1;
				let targetIndex = currentIndex + step;
				while (targetIndex >= 0 && targetIndex < state.captureGroups.length) {
					if (openIds.has(state.captureGroups[targetIndex].id)) break;
					targetIndex += step;
				}
				if (targetIndex < 0 || targetIndex >= state.captureGroups.length) return false;
				const next = [...state.captureGroups];
				[next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
				state.captureGroups = next;
				return true;
			})
		};

		await render(InspectorPanel, {
			props: {
				controller,
				ocr: getSharedOcrContext(),
				settingsOpen: false,
				width: 360,
				onResize: vi.fn(),
				onCloseSettings: vi.fn(),
				onRequestClearAllData: vi.fn()
			},
			context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
		});

		// c1 is index 2 in captureGroups (1-based) and c2 is index 4
		const moveUpFirst = page.getByRole('button', { name: 'Move capture 2 up' });
		const moveDownFirst = page.getByRole('button', { name: 'Move capture 2 down' });
		const moveUpLast = page.getByRole('button', { name: 'Move capture 4 up' });
		const moveDownLast = page.getByRole('button', { name: 'Move capture 4 down' });

		await expect.element(moveUpFirst).toBeDisabled();
		await expect.element(moveDownFirst).toBeEnabled();
		await expect.element(moveUpLast).toBeEnabled();
		await expect.element(moveDownLast).toBeDisabled();

		// Move c2 up to first listed position — its Move Up becomes disabled so focus shifts to its Move Down button
		await moveUpLast.click();
		expect(state.captureGroups.map((g) => g.id)).toEqual([
			'hidden-before',
			'c2',
			'hidden-mid',
			'c1',
			'hidden-after'
		]);
		const movedCardMoveUp = page.getByRole('button', { name: 'Move capture 2 up' });
		const movedCardMoveDown = page.getByRole('button', { name: 'Move capture 2 down' });
		await expect.element(movedCardMoveUp).toBeDisabled();
		await expect.element(movedCardMoveDown).toBeEnabled();
		await expect.poll(() => document.activeElement).toBe(movedCardMoveDown.element());
	});

	it('handles Alt+ArrowUp/Alt+ArrowDown on non-typing card controls without intercepting textarea or select', async () => {
		await page.viewport(1280, 800);
		const state = $state({
			captureGroups: [
				createTestCaptureGroup('c1', 0, 0, { latex: 'x = 1' }),
				createTestCaptureGroup('c2', 100, 0, { latex: 'y = 2' }),
				createTestCaptureGroup('c3', 200, 0, { latex: 'z = 3' })
			]
		});
		const openIds = new Set(['c1', 'c2', 'c3']);
		const baseController = createMockController();
		const reorderCapture = vi.fn((captureId: string, direction: 'up' | 'down') => {
			const idx = state.captureGroups.findIndex((g) => g.id === captureId);
			const target = idx + (direction === 'up' ? -1 : 1);
			if (idx === -1 || target < 0 || target >= state.captureGroups.length) return false;
			const next = [...state.captureGroups];
			[next[idx], next[target]] = [next[target], next[idx]];
			state.captureGroups = next;
			return true;
		});
		const controller: InspectorController = {
			...baseController,
			get captureGroups() {
				return state.captureGroups;
			},
			openCaptureSet: openIds,
			reorderCapture
		};

		const windowKeySpy = vi.fn();
		const onWindowKeydown = (e: KeyboardEvent) => {
			if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
				windowKeySpy(e.key);
			}
		};
		window.addEventListener('keydown', onWindowKeydown);
		try {
			await render(InspectorPanel, {
				props: {
					controller,
					ocr: getSharedOcrContext(),
					settingsOpen: false,
					width: 360,
					onResize: vi.fn(),
					onCloseSettings: vi.fn(),
					onRequestClearAllData: vi.fn()
				},
				context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
			});

			// Typing targets (<textarea> and <select>) must keep native Alt+Arrow behavior
			const secondTextarea = page.getByRole('textbox', { name: 'LaTeX source for capture 2' });
			await expect.element(secondTextarea).toBeVisible();
			const textareaEl = secondTextarea.element() as HTMLTextAreaElement;
			textareaEl.focus();
			const textareaUp = new KeyboardEvent('keydown', {
				key: 'ArrowUp',
				altKey: true,
				bubbles: true,
				cancelable: true
			});
			textareaEl.dispatchEvent(textareaUp);
			expect(textareaUp.defaultPrevented).toBe(false);
			expect(reorderCapture).not.toHaveBeenCalled();

			const secondSelect = page.getByRole('combobox', { name: 'OCR model for capture 2' });
			await expect.element(secondSelect).toBeVisible();
			const selectEl = secondSelect.element() as HTMLSelectElement;
			selectEl.focus();
			const selectDown = new KeyboardEvent('keydown', {
				key: 'ArrowDown',
				altKey: true,
				bubbles: true,
				cancelable: true
			});
			selectEl.dispatchEvent(selectDown);
			expect(selectDown.defaultPrevented).toBe(false);
			expect(reorderCapture).not.toHaveBeenCalled();

			expect(windowKeySpy).toHaveBeenCalledTimes(2);
			windowKeySpy.mockClear();

			// Non-typing card button triggers reorder and blocks leakage to window shortcuts
			const moveUpBtn = page.getByRole('button', { name: 'Move capture 2 up' });
			(moveUpBtn.element() as HTMLButtonElement).focus();

			await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
			expect(state.captureGroups.map((g) => g.id)).toEqual(['c2', 'c1', 'c3']);
			expect(windowKeySpy).not.toHaveBeenCalled();

			// At top boundary, focus shifts to the opposite reorder button (now Capture 1)
			const movedCardMoveDown = page.getByRole('button', { name: 'Move capture 1 down' });
			await expect.poll(() => document.activeElement).toBe(movedCardMoveDown.element());

			// At top boundary, Alt+ArrowUp is still intercepted so it does not leak to canvas shortcuts
			await userEvent.keyboard('{Alt>}{ArrowUp}{/Alt}');
			expect(state.captureGroups.map((g) => g.id)).toEqual(['c2', 'c1', 'c3']);
			expect(windowKeySpy).not.toHaveBeenCalled();

			await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
			expect(state.captureGroups.map((g) => g.id)).toEqual(['c1', 'c2', 'c3']);
			expect(windowKeySpy).not.toHaveBeenCalled();
		} finally {
			window.removeEventListener('keydown', onWindowKeydown);
		}
	});

	it('counts only ready listed captures for Copy all (N), copies in reordered sidebar order, and shows feedback', async () => {
		await page.viewport(1280, 800);
		const state = $state({
			captureGroups: [
				createTestCaptureGroup('unlisted', 0, 0, { latex: 'u = 9' }),
				createTestCaptureGroup('ready-1', 100, 0, { latex: 'a = 1' }),
				createTestCaptureGroup('pending', 200, 0, { latex: 'p = 2', isRecognizing: true }),
				createTestCaptureGroup('empty', 300, 0, { latex: '   ' }),
				createTestCaptureGroup('delims-only', 400, 0, { latex: '$$$$' }),
				createTestCaptureGroup('errored', 500, 0, { latex: 'e = 3', ocrError: 'Failed' }),
				createTestCaptureGroup('ready-2', 600, 0, { latex: '$$b = 2$$' })
			]
		});
		const openIds = new Set(['ready-1', 'pending', 'empty', 'delims-only', 'errored', 'ready-2']);
		let clipboardText = '';
		let shouldFailCopy = false;
		const baseController = createMockController();
		const controller: InspectorController = {
			...baseController,
			get captureGroups() {
				return state.captureGroups;
			},
			openCaptureSet: openIds,
			reorderCapture: vi.fn((captureId: string, direction: 'up' | 'down') => {
				const idx = state.captureGroups.findIndex((g) => g.id === captureId);
				if (idx === -1 || !openIds.has(captureId)) return false;
				const step = direction === 'up' ? -1 : 1;
				let target = idx + step;
				while (target >= 0 && target < state.captureGroups.length) {
					if (openIds.has(state.captureGroups[target].id)) break;
					target += step;
				}
				if (target < 0 || target >= state.captureGroups.length) return false;
				const next = [...state.captureGroups];
				[next[idx], next[target]] = [next[target], next[idx]];
				state.captureGroups = next;
				return true;
			}),
			copyAllForLlm: vi.fn(() => {
				if (shouldFailCopy) return Promise.resolve(false);
				const ready = state.captureGroups
					.filter(
						(g) => openIds.has(g.id) && !g.isRecognizing && !g.ocrError && g.latex.trim().length > 0
					)
					.map((g) => g.latex);
				clipboardText = formatAllForLlm(ready);
				return Promise.resolve(clipboardText.length > 0);
			})
		};

		await render(InspectorPanel, {
			props: {
				controller,
				ocr: getSharedOcrContext(),
				settingsOpen: false,
				width: 360,
				onResize: vi.fn(),
				onCloseSettings: vi.fn(),
				onRequestClearAllData: vi.fn()
			},
			context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
		});

		const copyAllBtn = page.getByRole('button', { name: 'Copy all (2)' });
		await expect.element(copyAllBtn).toBeVisible();
		await expect.element(copyAllBtn).toBeEnabled();

		// Initial order of listed ready cards: ready-1, ready-2
		await copyAllBtn.click();
		expect(clipboardText).toBe('$$\na = 1\n$$\n\n$$\nb = 2\n$$');
		expect(toastStore.message).toBe('Copied 2 equations to clipboard.');
		expect(toastStore.tone).toBe('status');

		// Reorder ready-1 and ready-2 in sidebar order
		state.captureGroups = [
			state.captureGroups[0],
			state.captureGroups[6],
			state.captureGroups[2],
			state.captureGroups[3],
			state.captureGroups[4],
			state.captureGroups[5],
			state.captureGroups[1]
		];
		await page.getByRole('button', { name: /Copied|Copy all \(2\)/ }).click();
		expect(clipboardText).toBe('$$\nb = 2\n$$\n\n$$\na = 1\n$$');

		// Failure surfaces error toast
		shouldFailCopy = true;
		await page.getByRole('button', { name: /Copied|Copy all \(2\)/ }).click();
		expect(toastStore.message).toBe('Could not copy to clipboard.');
		expect(toastStore.tone).toBe('error');
	});

	it('disables Copy all (0) when no listed capture has ready LaTeX', async () => {
		await page.viewport(1280, 800);
		const controller = createMockController([
			createTestCaptureGroup('pending', 0, 0, { latex: 'x^2', isRecognizing: true }),
			createTestCaptureGroup('empty', 100, 0, { latex: '   ' }),
			createTestCaptureGroup('err', 200, 0, { latex: 'y^2', ocrError: 'Timeout' })
		]);

		await render(InspectorPanel, {
			controller,
			ocr: getSharedOcrContext(),
			settingsOpen: false,
			width: 280,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		const copyAllBtn = page.getByRole('button', { name: 'Copy all (0)' });
		await expect.element(copyAllBtn).toBeVisible();
		await expect.element(copyAllBtn).toBeDisabled();

		const header = document.querySelector('.inspector-header') as HTMLElement;
		expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
	});
});
