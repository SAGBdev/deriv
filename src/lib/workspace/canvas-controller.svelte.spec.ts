import { describe, expect, it, vi } from 'vitest';
import { computeCaptureChains } from './graph.ts';
import { CanvasController } from './canvas-controller.svelte.ts';
import type { CaptureGroup } from './types.ts';

vi.mock('./graph.ts', { spy: true });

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

function makeController() {
	return new CanvasController({
		recognizeWithModel: vi.fn(),
		getModelLabel: () => 'Mock',
		getActiveModelSummary: () => 'Mock',
		getResolvedTheme: () => 'light',
		isSettingsOpen: () => false,
		closeSettings: vi.fn(),
		isClearConfirmOpen: () => false,
		requestClear: vi.fn(),
		toggleSidebar: vi.fn()
	});
}

describe('CanvasController drag graph deferral', () => {
	it('defers computeCaptureChains during active handle drags and recomputes once on drop', () => {
		const spy = vi.mocked(computeCaptureChains);
		spy.mockClear();
		const controller = makeController();
		const g1 = makeGroup('g1', 100, 100);
		const g2 = makeGroup('g2', 300, 100);
		controller.captureGroups = [g1, g2];
		controller.links = [{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }];

		// Initial read computes chains once
		expect(controller.chains).toHaveLength(1);
		spy.mockClear();

		// Start handle drag on g1
		const downEvent = new PointerEvent('pointerdown', {
			button: 0,
			pointerId: 1,
			clientX: 100,
			clientY: 100
		});
		controller.startHandleDrag(downEvent, controller.captureGroups[0]);

		// Simulate 20 drag moves; reading controller.chains must not re-run computeCaptureChains
		for (let i = 1; i <= 20; i++) {
			const moveEvent = new PointerEvent('pointermove', {
				button: 0,
				pointerId: 1,
				clientX: 100 + i * 5,
				clientY: 100 + i * 3
			});
			controller.moveHandleDrag(moveEvent);
			expect(controller.chains).toHaveLength(1);
		}
		expect(spy).not.toHaveBeenCalled();

		// Finishing drag resumes reactive updates and recomputes once
		const upEvent = new PointerEvent('pointerup', {
			button: 0,
			pointerId: 1,
			clientX: 200,
			clientY: 160
		});
		controller.finishHandleDrag(upEvent);
		expect(controller.chains).toHaveLength(1);
		expect(spy).toHaveBeenCalledTimes(1);
	});
});
