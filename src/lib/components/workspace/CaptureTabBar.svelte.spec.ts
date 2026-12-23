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
		isRecognizing: false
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
});
