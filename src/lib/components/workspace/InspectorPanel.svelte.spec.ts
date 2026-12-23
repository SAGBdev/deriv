import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import {
	getSharedOcrSettingsStore,
	resetSharedOcrSettingsStore
} from '#lib/ocr/settings.svelte.ts';
import '#lib/styles/tokens.css';
import type { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';
import type { CaptureGroup } from '#lib/workspace/types.ts';
import InspectorPanel from './InspectorPanel.svelte';

function createMockController(captureGroups: CaptureGroup[] = []): CanvasController {
	return {
		viewportWidth: 1280,
		viewportHeight: 800,
		captureGroups,
		chains: [],
		openChainId: null,
		zoomedChainId: null,
		camera: { x: 0, y: 0, zoom: 1 },
		effectiveMode: 'write',
		transitioningCaptureId: null,
		selectedCaptureSet: new Set<string>(),
		chainFormat: 'aligned',
		copiedChainId: null,
		closePopover: vi.fn(),
		closeChainPopover: vi.fn(),
		focusCapture: vi.fn(),
		focusChain: vi.fn(),
		setChainFormat: vi.fn(),
		updateCaptureLatex: vi.fn(),
		updateCaptureComment: vi.fn(),
		rerunCaptureGroup: vi.fn(),
		unlinkCapture: vi.fn(),
		copyChainOutput: vi.fn(),
		toggleChainZoom: vi.fn(),
		setCaptureModelOverride: vi.fn(),
		handlePopoverDblClick: vi.fn(),
		copyForLlm: vi.fn(),
		toggleCaptureZoom: vi.fn(),
		deleteCaptureGroup: vi.fn()
	} as unknown as CanvasController;
}

function makeOpenCapture(id = 'cap-1'): CaptureGroup {
	return {
		id,
		rect: { x: 0, y: 0, width: 120, height: 60 },
		latex: 'x^2',
		isRecognizing: false,
		ocrError: null,
		open: true,
		zoomed: false,
		copied: false,
		modelLabel: 'Mock',
		comment: '',
		ocrNote: null,
		ocrProgress: null,
		modelOverride: null
	};
}

describe('InspectorPanel', () => {
	beforeEach(() => {
		localStorage.clear();
		resetSharedOcrSettingsStore();
	});

	it('steps inspector width by 40px on desktop and uses aria-disabled without losing focus at bounds', async () => {
		await page.viewport(1280, 800);
		const onResize = vi.fn();
		const controller = createMockController([makeOpenCapture()]);
		const ocrSettings = getSharedOcrSettingsStore();

		const view = await render(InspectorPanel, {
			controller,
			ocrSettings,
			settingsOpen: false,
			sidebarThin: false,
			width: 360,
			activeProviderLabel: 'Mock OCR',
			globalModelSummary: 'Mock OCR',
			modelOptions: [],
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
			ocrSettings,
			settingsOpen: false,
			sidebarThin: false,
			width: 560,
			activeProviderLabel: 'Mock OCR',
			globalModelSummary: 'Mock OCR',
			modelOptions: [],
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
			ocrSettings,
			settingsOpen: false,
			sidebarThin: false,
			width: 280,
			activeProviderLabel: 'Mock OCR',
			globalModelSummary: 'Mock OCR',
			modelOptions: [],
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
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			controller,
			ocrSettings,
			settingsOpen: true,
			sidebarThin: false,
			width: 360,
			activeProviderLabel: 'Mock OCR',
			globalModelSummary: 'Mock OCR',
			modelOptions: [],
			onResize,
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		const providerSelect = page.getByRole('combobox', { name: 'Default OCR provider' });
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
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			controller,
			ocrSettings,
			settingsOpen: false,
			sidebarThin: false,
			width: 360,
			activeProviderLabel: 'Mock OCR',
			globalModelSummary: 'Mock OCR',
			modelOptions: [],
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
		const capture = $state(makeOpenCapture());
		const controller = createMockController([capture]);
		(controller.closePopover as ReturnType<typeof vi.fn>).mockImplementation(() => {
			capture.open = false;
		});
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			controller,
			ocrSettings,
			settingsOpen: false,
			sidebarThin: false,
			width: 360,
			activeProviderLabel: 'Mock OCR',
			globalModelSummary: 'Mock OCR',
			modelOptions: [],
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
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
			const captures = $state([makeOpenCapture()]);
			const controller = createMockController(captures);
			(controller.closePopover as ReturnType<typeof vi.fn>).mockImplementation(() => {
				captures.splice(0, captures.length);
			});
			const ocrSettings = getSharedOcrSettingsStore();

			await render(InspectorPanel, {
				controller,
				ocrSettings,
				settingsOpen: false,
				sidebarThin: false,
				width: 360,
				activeProviderLabel: 'Mock OCR',
				globalModelSummary: 'Mock OCR',
				modelOptions: [],
				onResize: vi.fn(),
				onCloseSettings: vi.fn(),
				onRequestClearAllData: vi.fn()
			});

			await page.getByRole('button', { name: 'Close inspector' }).click();
			await expect.poll(() => document.activeElement).toBe(workspaceMain);
		} finally {
			workspaceMain.remove();
		}
	});
});
