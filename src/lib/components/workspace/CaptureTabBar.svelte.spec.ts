import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it, vi } from 'vitest';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import { restoreFocusAfterTick } from '#lib/a11y/focus.ts';
import { createTestCaptureGroup } from '#lib/workspace/test-helpers.ts';
import CaptureTabBar from './CaptureTabBar.svelte';

vi.mock('#lib/a11y/focus.ts', { spy: true });

function makeGroup(id: string, x: number, y: number) {
	return createTestCaptureGroup(id, x, y, { width: 120, height: 60 });
}

function baseHandlers() {
	return {
		onSelect: vi.fn(),
		onStartDrag: vi.fn(),
		onMoveDrag: vi.fn(),
		onFinishDrag: vi.fn(),
		onStartLink: vi.fn(),
		onMoveLink: vi.fn(),
		onFinishLink: vi.fn(),
		onRerun: vi.fn(),
		onCopy: vi.fn(),
		onToggleZoom: vi.fn(),
		onDelete: vi.fn(),
		onToggleOpen: vi.fn()
	};
}

describe('CaptureTabBar culling and transform positioning', () => {
	it('culls off-screen capture tabs and positions visible tabs with translate3d transform', async () => {
		const visible = makeGroup('vis', 200, 200);
		const offscreen = makeGroup('off', 3000, 3000);

		await render(CaptureTabBar, {
			groups: [visible, offscreen],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(),
				viewportWidth: 800,
				viewportHeight: 600
			},
			actions: baseHandlers()
		});

		const anchors = document.querySelectorAll<HTMLElement>('.capture-tab-anchor');
		expect(anchors).toHaveLength(1);
		expect(anchors[0].style.transform).toContain('translate3d(');
		expect(anchors[0].style.transform).toContain('translate(-50%, -100%)');
		expect(anchors[0].style.left).toBe('');
		expect(anchors[0].style.top).toBe('');
	});

	it('skips culling when viewport dimensions are 0 before initial ResizeObserver measurement', async () => {
		const g1 = makeGroup('g1', 100, 100);
		const g2 = makeGroup('g2', 5000, 5000);

		await render(CaptureTabBar, {
			groups: [g1, g2],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(),
				viewportWidth: 0,
				viewportHeight: 0
			},
			actions: baseHandlers()
		});

		const tabs = document.querySelectorAll<HTMLElement>('.capture-tab');
		expect(tabs).toHaveLength(2);
	});

	it('returns focus to .tab-drag-handle and .tab-link-handle when dismissing move and link panels', async () => {
		const g1 = makeGroup('g1', 200, 200);
		const g2 = makeGroup('g2', 420, 200);
		const onExitMoveMode = vi.fn();
		const onCancelLinkPicker = vi.fn();
		const onCompleteLink = vi.fn().mockReturnValue(true);

		const actions = {
			...baseHandlers(),
			onExitMoveMode,
			onCancelLinkPicker,
			onCompleteLink
		};

		const view = await render(CaptureTabBar, {
			props: {
				groups: [g1, g2],
				camera: { x: 0, y: 0, zoom: 1 },
				state: {
					selectedIds: new Set<string>(['g1']),
					movingCaptureId: 'g1',
					linkingFromCaptureId: null,
					eligibleLinkTargets: [],
					viewportWidth: 800,
					viewportHeight: 600
				},
				actions
			},
			context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
		});

		const doneBtn = document.querySelector<HTMLButtonElement>('.move-panel .inline-done-btn')!;
		const restoreSpy = vi.mocked(restoreFocusAfterTick);
		restoreSpy.mockClear();
		doneBtn.focus();
		doneBtn.click();
		await view.rerender({
			groups: [g1, g2],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(['g1']),
				movingCaptureId: null,
				linkingFromCaptureId: null,
				eligibleLinkTargets: [],
				viewportWidth: 800,
				viewportHeight: 600
			},
			actions
		});
		expect(onExitMoveMode).toHaveBeenCalledTimes(1);
		expect(restoreSpy).toHaveBeenCalledTimes(1);
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('[data-capture-id="g1"] .tab-drag-handle'));

		await view.rerender({
			groups: [g1, g2],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(['g1']),
				movingCaptureId: null,
				linkingFromCaptureId: 'g1',
				eligibleLinkTargets: [g2],
				viewportWidth: 800,
				viewportHeight: 600
			},
			actions
		});

		const linkTargetBtn = document.querySelector<HTMLButtonElement>(
			'.link-panel .link-target-btn'
		)!;
		restoreSpy.mockClear();
		linkTargetBtn.focus();
		linkTargetBtn.click();
		await view.rerender({
			groups: [g1, g2],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(['g1']),
				movingCaptureId: null,
				linkingFromCaptureId: null,
				eligibleLinkTargets: [],
				viewportWidth: 800,
				viewportHeight: 600
			},
			actions
		});
		expect(onCompleteLink).toHaveBeenCalledWith('g2');
		expect(restoreSpy).toHaveBeenCalledTimes(1);
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('[data-capture-id="g1"] .tab-link-handle'));
	});

	it('preserves externally focused element on external mode-exit prop transitions', async () => {
		const g1 = makeGroup('g1', 200, 200);
		const externalBtn = document.createElement('button');
		externalBtn.textContent = 'External control';
		document.body.appendChild(externalBtn);

		try {
			const view = await render(CaptureTabBar, {
				props: {
					groups: [g1],
					camera: { x: 0, y: 0, zoom: 1 },
					state: {
						selectedIds: new Set<string>(['g1']),
						movingCaptureId: 'g1',
						viewportWidth: 800,
						viewportHeight: 600
					},
					actions: baseHandlers()
				},
				context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, createFocusRegistry()]])
			});

			externalBtn.focus();
			await view.rerender({
				groups: [g1],
				camera: { x: 0, y: 0, zoom: 1 },
				state: {
					selectedIds: new Set<string>(['g1']),
					movingCaptureId: null,
					viewportWidth: 800,
					viewportHeight: 600
				},
				actions: baseHandlers()
			});

			await expect.poll(() => document.activeElement).toBe(externalBtn);
		} finally {
			externalBtn.remove();
		}
	});
	it('preserves 1-based capture indices when earlier captures are culled and matches Done label in name', async () => {
		const offscreenFirst = makeGroup('off-1', 3000, 3000);
		const visibleSecond = makeGroup('vis-2', 200, 200);

		await render(CaptureTabBar, {
			groups: [offscreenFirst, visibleSecond],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(['vis-2']),
				movingCaptureId: 'vis-2',
				viewportWidth: 800,
				viewportHeight: 600
			},
			actions: baseHandlers()
		});

		await expect.element(page.getByRole('group', { name: 'Capture 2 actions' })).toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Move capture 2' })).toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Link capture 2 to another capture' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Open capture 2 formula' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('group', { name: 'Move capture 2 controls' }))
			.toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Move capture 2 up' })).toBeVisible();

		const doneBtn = page.getByRole('button', { name: 'Done moving capture 2' });
		await expect.element(doneBtn).toBeVisible();
		const doneEl = doneBtn.element();
		expect(doneEl.textContent?.trim()).toBe('Done');
		expect(doneEl.getAttribute('aria-label')?.startsWith('Done')).toBe(true);
	});

	it('defers onSelect from pointerdown to click while stopping pointerdown propagation to the canvas', async () => {
		const g1 = makeGroup('g1', 200, 200);
		const actions = baseHandlers();
		const parentPointerDown = vi.fn();

		const { container } = await render(CaptureTabBar, {
			groups: [g1],
			camera: { x: 0, y: 0, zoom: 1 },
			state: {
				selectedIds: new Set<string>(),
				viewportWidth: 800,
				viewportHeight: 600
			},
			actions
		});
		document.body.addEventListener('pointerdown', parentPointerDown);

		const anchor = container.querySelector<HTMLElement>('.capture-tab-anchor')!;
		const deleteBtn = container.querySelector<HTMLButtonElement>('.delete-capture-btn')!;

		// pointerdown on anchor or button stops propagation without calling onSelect
		anchor.dispatchEvent(
			new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1 })
		);
		deleteBtn.dispatchEvent(
			new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 2 })
		);
		expect(parentPointerDown).not.toHaveBeenCalled();
		expect(actions.onSelect).not.toHaveBeenCalled();
		expect(actions.onDelete).not.toHaveBeenCalled();

		// pointercancel or sliding off without click does not select or trigger button action
		deleteBtn.dispatchEvent(
			new PointerEvent('pointercancel', { bubbles: true, cancelable: true, pointerId: 2 })
		);
		expect(actions.onSelect).not.toHaveBeenCalled();
		expect(actions.onDelete).not.toHaveBeenCalled();

		// Completing click (native pointer release or keyboard Enter/Space activation) invokes onSelect
		const rerunBtn = container.querySelector<HTMLButtonElement>(
			'button[aria-label="Re-run OCR for capture 1"]'
		)!;
		rerunBtn.click();
		expect(actions.onRerun).toHaveBeenCalledTimes(1);
		expect(actions.onSelect).toHaveBeenCalledTimes(1);
		expect(actions.onSelect).toHaveBeenCalledWith('g1');

		document.body.removeEventListener('pointerdown', parentPointerDown);
	});
});
