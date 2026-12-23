import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import {
	getSharedOcrSettingsStore,
	resetSharedOcrSettingsStore
} from '#lib/ocr/settings.svelte.ts';
import '#lib/styles/index.css';
import { computeCaptureChains } from '#lib/workspace/graph.ts';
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
		chains: [],
		openChainId: null,
		zoomedChainId: null,
		openCaptureSet: new Set(captureGroups.map((g) => g.id)),
		zoomedCaptureId: null,
		copiedCaptureId: null,
		transitioningCaptureId: null,
		selectedCaptureSet: new Set<string>(),
		selectedImageSet: new Set<string>(),
		chainFormat: 'aligned',
		copiedChainId: null,
		closePopover: vi.fn(),
		closeChainPopover: vi.fn(),
		focusCapture: vi.fn(),
		focusImage: vi.fn(),
		focusChain: vi.fn(),
		setChainFormat: vi.fn(),
		updateCaptureLatex: vi.fn(),
		updateCaptureComment: vi.fn(),
		rerunCaptureGroup: vi.fn(),
		unlinkCapture: vi.fn(),
		copyChainOutput: vi.fn().mockResolvedValue(undefined),
		toggleChainZoom: vi.fn(),
		setCaptureModelOverride: vi.fn(),
		handlePopoverDblClick: vi.fn(),
		copyForLlm: vi.fn().mockResolvedValue(undefined),
		toggleCaptureZoom: vi.fn(),
		deleteCaptureGroup: vi.fn()
	};
}

function makeOpenCapture(id = 'cap-1'): CaptureGroup {
	return createTestCaptureGroup(id, 0, 0, { width: 120, height: 60, latex: 'x^2' });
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
			ocrSettings,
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
			ocrSettings,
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
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			controller,
			ocrSettings,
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
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			controller,
			ocrSettings,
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
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			props: {
				controller,
				ocrSettings,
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
			const ocrSettings = getSharedOcrSettingsStore();

			await render(InspectorPanel, {
				props: {
					controller,
					ocrSettings,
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

	it('closes both an open chain and open captures on Close inspector and hides empty Inspector tab', async () => {
		await page.viewport(1280, 800);
		const c1 = makeOpenCapture('c1');
		const c2 = makeOpenCapture('c2');
		let openCaptureSet = $state(new Set<string>([c1.id, c2.id]));
		const chain = computeCaptureChains(
			[c1, c2],
			[{ id: 'l1', fromId: c1.id, toId: c2.id, label: '' }]
		)[0];
		let openChainId = $state<string | null>(chain.id);
		const closeChainPopover = vi.fn(() => {
			openChainId = null;
		});
		const closePopover = vi.fn(() => {
			openCaptureSet = new Set();
		});
		const baseController = createMockController([c1, c2]);
		const controller: InspectorController = {
			...baseController,
			chains: [chain],
			get openChainId() {
				return openChainId;
			},
			get openCaptureSet() {
				return openCaptureSet;
			},
			closeChainPopover,
			closePopover
		};

		await render(InspectorPanel, {
			controller,
			ocrSettings: getSharedOcrSettingsStore(),
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await page.getByRole('button', { name: 'Close inspector' }).click();
		expect(closeChainPopover).toHaveBeenCalledTimes(1);
		expect(closePopover).toHaveBeenCalledTimes(1);

		await page.getByRole('button', { name: /open inspector outline/i }).click();
		expect(document.querySelectorAll('.inspector-tabs [role="tab"]')).toHaveLength(1);
		expect(document.querySelector('.footer-link')).toBeNull();
	});
	it('sets aria-current="true" on active chain and capture outline buttons and omits it on inactive items', async () => {
		await page.viewport(1280, 800);
		const c1 = createTestCaptureGroup('c1', 0, 0, { width: 120, height: 60, latex: 'a = 1' });
		const c2 = createTestCaptureGroup('c2', 140, 0, { width: 120, height: 60, latex: 'b = 2' });
		const c3 = createTestCaptureGroup('c3', 0, 100, { width: 120, height: 60, latex: 'c = 3' });
		const c4 = createTestCaptureGroup('c4', 140, 100, { width: 120, height: 60, latex: 'd = 4' });
		const chains = computeCaptureChains(
			[c1, c2, c3, c4],
			[
				{ id: 'l1', fromId: c1.id, toId: c2.id, label: '' },
				{ id: 'l2', fromId: c3.id, toId: c4.id, label: '' }
			]
		);
		const baseController = createMockController([c1, c2, c3, c4]);
		const controller: InspectorController = {
			...baseController,
			chains,
			openChainId: chains[0].id,
			openCaptureSet: new Set([c1.id]),
			selectedCaptureSet: new Set([c2.id])
		};

		await render(InspectorPanel, {
			controller,
			ocrSettings: getSharedOcrSettingsStore(),
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await page.getByRole('tab', { name: /Outline/ }).click();

		const activeGroupBtn = page.getByRole('button', { name: /Group 1/ });
		const inactiveGroupBtn = page.getByRole('button', { name: /Group 2/ });
		await expect.element(activeGroupBtn).toHaveAttribute('aria-current', 'true');
		expect(inactiveGroupBtn.element().hasAttribute('aria-current')).toBe(false);

		const activeCaptureBtn = page.getByRole('button', { name: 'b = 2' });
		const inactiveCaptureBtn = page.getByRole('button', { name: 'a = 1' });
		await expect.element(activeCaptureBtn).toHaveAttribute('aria-current', 'true');
		expect(inactiveCaptureBtn.element().hasAttribute('aria-current')).toBe(false);
	});

	it('passes 1-based captureIndex from full captureGroups to docked CapturePopover and groupIndex to docked ChainPopover', async () => {
		await page.viewport(1280, 800);
		const c1 = makeOpenCapture('c1');
		const c2 = makeOpenCapture('c2');
		const baseController = createMockController([c1, c2]);
		// Only the second capture is open — its index must remain 2, not 1
		const captureController: InspectorController = {
			...baseController,
			openCaptureSet: new Set(['c2'])
		};

		const view = await render(InspectorPanel, {
			controller: captureController,
			ocrSettings: getSharedOcrSettingsStore(),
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

		// Open second chain out of two chains — its groupIndex must be 2
		const c3 = makeOpenCapture('c3');
		const c4 = makeOpenCapture('c4');
		const chains = computeCaptureChains(
			[c1, c2, c3, c4],
			[
				{ id: 'l1', fromId: c1.id, toId: c2.id, label: '' },
				{ id: 'l2', fromId: c3.id, toId: c4.id, label: '' }
			]
		);
		const chainController: InspectorController = {
			...createMockController([c1, c2, c3, c4]),
			chains,
			openChainId: chains[1].id,
			openCaptureSet: new Set()
		};

		await view.rerender({
			controller: chainController,
			ocrSettings: getSharedOcrSettingsStore(),
			settingsOpen: false,
			width: 360,
			onResize: vi.fn(),
			onCloseSettings: vi.fn(),
			onRequestClearAllData: vi.fn()
		});

		await expect.element(page.getByText('Group 2', { exact: true })).toBeVisible();
		await expect.element(page.getByText('2 linked', { exact: true })).toBeVisible();
		await expect.element(page.getByRole('group', { name: 'Group 2 actions' })).toBeVisible();
	});

	it('lists imported images in the inspector outline and focuses them when activated', async () => {
		await page.viewport(1280, 800);
		const img = createTestImage('img-1', 40, 60, { width: 200, height: 120 });
		const controller = createMockController([], [img]);
		const ocrSettings = getSharedOcrSettingsStore();

		await render(InspectorPanel, {
			props: {
				controller,
				ocrSettings,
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
});
