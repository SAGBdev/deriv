import { render } from 'vitest-browser-svelte';
import { describe, expect, it, vi } from 'vitest';
import type { CaptureGroup } from '#lib/workspace/types.ts';
import CaptureTabBar from './CaptureTabBar.svelte';

function makeGroup(id: string, x: number, y: number): CaptureGroup {
	return {
		id,
		rect: { x, y, width: 120, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: 'x',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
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
			selectedIds: new Set<string>(),
			camera: { x: 0, y: 0, zoom: 1 },
			viewportWidth: 800,
			viewportHeight: 600,
			...baseHandlers()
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
			selectedIds: new Set<string>(),
			camera: { x: 0, y: 0, zoom: 1 },
			viewportWidth: 0,
			viewportHeight: 0,
			...baseHandlers()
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

		const view = await render(CaptureTabBar, {
			groups: [g1, g2],
			selectedIds: new Set<string>(['g1']),
			camera: { x: 0, y: 0, zoom: 1 },
			movingCaptureId: 'g1',
			linkingFromCaptureId: null,
			eligibleLinkTargets: [],
			viewportWidth: 800,
			viewportHeight: 600,
			onExitMoveMode,
			onCancelLinkPicker,
			onCompleteLink,
			...baseHandlers()
		});

		const doneBtn = document.querySelector<HTMLButtonElement>('.move-panel .inline-done-btn')!;
		doneBtn.focus();
		doneBtn.click();
		await view.rerender({
			groups: [g1, g2],
			selectedIds: new Set<string>(['g1']),
			camera: { x: 0, y: 0, zoom: 1 },
			movingCaptureId: null,
			linkingFromCaptureId: null,
			eligibleLinkTargets: [],
			viewportWidth: 800,
			viewportHeight: 600,
			onExitMoveMode,
			onCancelLinkPicker,
			onCompleteLink,
			...baseHandlers()
		});
		expect(onExitMoveMode).toHaveBeenCalledTimes(1);
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('[data-capture-id="g1"] .tab-drag-handle'));

		await view.rerender({
			groups: [g1, g2],
			selectedIds: new Set<string>(['g1']),
			camera: { x: 0, y: 0, zoom: 1 },
			movingCaptureId: null,
			linkingFromCaptureId: 'g1',
			eligibleLinkTargets: [g2],
			viewportWidth: 800,
			viewportHeight: 600,
			onExitMoveMode,
			onCancelLinkPicker,
			onCompleteLink,
			...baseHandlers()
		});

		const linkTargetBtn = document.querySelector<HTMLButtonElement>(
			'.link-panel .link-target-btn'
		)!;
		linkTargetBtn.focus();
		linkTargetBtn.click();
		await view.rerender({
			groups: [g1, g2],
			selectedIds: new Set<string>(['g1']),
			camera: { x: 0, y: 0, zoom: 1 },
			movingCaptureId: null,
			linkingFromCaptureId: null,
			eligibleLinkTargets: [],
			viewportWidth: 800,
			viewportHeight: 600,
			onExitMoveMode,
			onCancelLinkPicker,
			onCompleteLink,
			...baseHandlers()
		});
		expect(onCompleteLink).toHaveBeenCalledWith('g2');
		await expect
			.poll(() => document.activeElement)
			.toBe(document.querySelector('[data-capture-id="g1"] .tab-link-handle'));
	});
});
