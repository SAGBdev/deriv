import { describe, expect, it, vi } from 'vitest';
import { computeBounds } from '#lib/canvas/geometry.ts';
import type { Stroke } from '#lib/canvas/types.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasDraftCaptureController, DRAFT_CAPTURE_STEP_PX } from './canvas-draft-capture.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';

function makeStroke(id: string, x: number, y: number): Stroke {
	const points = [
		{ x, y, pressure: 0.5 },
		{ x: x + 40, y: y + 10, pressure: 0.5 }
	];
	return {
		id,
		points,
		bounds: computeBounds(points, 4),
		color: '#171614',
		baseWidth: 4
	};
}

function createHarness(prefersReducedMotion = true) {
	const doc = new CanvasDocumentState();
	const state = new CanvasUiState();
	const scheduleRender = vi.fn();
	const schedulePersist = vi.fn();
	const runCaptureGroup = vi.fn(() => Promise.resolve());
	const announce = vi.fn();
	const exitMoveMode = vi.fn();
	const cancelLinkPicker = vi.fn();

	const draftCapture = new CanvasDraftCaptureController({
		doc,
		state,
		viewport: {
			getCanvasRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
			scheduleRender
		},
		persistence: { schedulePersist },
		host: {
			getActiveModelSummary: () => 'Mock',
			prefersReducedMotion: () => prefersReducedMotion
		},
		runCaptureGroup,
		announce,
		exitMoveMode,
		cancelLinkPicker
	});

	return {
		doc,
		state,
		draftCapture,
		spies: {
			scheduleRender,
			schedulePersist,
			runCaptureGroup,
			announce,
			exitMoveMode,
			cancelLinkPicker
		}
	};
}

describe('CanvasDraftCaptureController', () => {
	it('exports the shared draft capture step constant', () => {
		expect(DRAFT_CAPTURE_STEP_PX).toBe(24);
	});

	it('creates captures for intersecting images without shrink animation and tightens stroke captures with shrink animation', () => {
		const { doc, state, draftCapture, spies } = createHarness(false);

		doc.images = [
			{
				id: 'img-1',
				rect: { x: 100, y: 120, width: 180, height: 90 },
				canvas: {} as HTMLCanvasElement
			}
		];
		const imgGroup = draftCapture.createCaptureFromRect({ x: 90, y: 110, width: 200, height: 110 });
		expect(imgGroup).not.toBeNull();
		expect(imgGroup?.rect).toEqual({ x: 90, y: 110, width: 200, height: 110 });
		expect(draftCapture.getShrinkAnims()[imgGroup!.id]).toBeUndefined();
		expect(state.selectedCaptureIds).toEqual([imgGroup!.id]);

		doc.images = [];
		doc.addStroke(makeStroke('s1', 300, 200));
		const strokeGroup = draftCapture.createCaptureFromRect({
			x: 250,
			y: 150,
			width: 200,
			height: 150
		});
		expect(strokeGroup).not.toBeNull();
		expect(draftCapture.getShrinkAnims()[strokeGroup!.id]).toBeDefined();
		expect(spies.runCaptureGroup).toHaveBeenCalledTimes(2);
		expect(spies.schedulePersist).toHaveBeenCalledWith('captures');

		draftCapture.clearShrinkAnim(strokeGroup!.id);
		expect(draftCapture.getShrinkAnims()[strokeGroup!.id]).toBeUndefined();
	});

	it('prunes expired shrink animations at or past duration while keeping active ones', () => {
		const { doc, draftCapture } = createHarness(false);
		doc.addStroke(makeStroke('s1', 100, 100));
		const first = draftCapture.createCaptureFromRect({ x: 80, y: 80, width: 120, height: 100 });
		doc.addStroke(makeStroke('s2', 300, 100));
		const second = draftCapture.createCaptureFromRect({ x: 280, y: 80, width: 120, height: 100 });
		expect(first).not.toBeNull();
		expect(second).not.toBeNull();

		const firstAnim = draftCapture.getShrinkAnims()[first!.id]!;
		const secondAnim = draftCapture.getShrinkAnims()[second!.id]!;
		expect(firstAnim).toBeDefined();
		expect(secondAnim).toBeDefined();

		// Not yet expired
		draftCapture.pruneExpiredShrinkAnims(firstAnim.start + firstAnim.duration - 1);
		expect(draftCapture.getShrinkAnims()[first!.id]).toBeDefined();
		expect(draftCapture.getShrinkAnims()[second!.id]).toBeDefined();

		// Exactly at duration -> pruned
		const pruneAt = Math.max(
			firstAnim.start + firstAnim.duration,
			secondAnim.start + secondAnim.duration
		);
		draftCapture.pruneExpiredShrinkAnims(pruneAt);
		expect(draftCapture.getShrinkAnims()[first!.id]).toBeUndefined();
		expect(draftCapture.getShrinkAnims()[second!.id]).toBeUndefined();
	});

	it('prunes shrink animations at start + duration even when floating-point subtraction rounds down', () => {
		const nowSpy = vi.spyOn(performance, 'now').mockReturnValue(413.511689);
		try {
			const { doc, draftCapture } = createHarness(false);
			doc.addStroke(makeStroke('s1', 100, 100));
			const group = draftCapture.createCaptureFromRect({ x: 80, y: 80, width: 120, height: 100 });
			expect(group).not.toBeNull();

			const anim = draftCapture.getShrinkAnims()[group!.id]!;
			expect(anim).toBeDefined();

			draftCapture.pruneExpiredShrinkAnims(anim.start + anim.duration);
			expect(draftCapture.getShrinkAnims()[group!.id]).toBeUndefined();
		} finally {
			nowSpy.mockRestore();
		}
	});

	it('captures selected images directly or places, nudges, resizes, commits, and cancels a draft box', () => {
		const { doc, state, draftCapture, spies } = createHarness();

		doc.images = [
			{
				id: 'img-1',
				rect: { x: 100, y: 120, width: 180, height: 90 },
				canvas: {} as HTMLCanvasElement
			}
		];
		state.selectSingleImage('img-1');
		const created = draftCapture.captureSelectedOrStartDraft();
		expect(created?.rect).toEqual({ x: 100, y: 120, width: 180, height: 90 });

		doc.images = [];
		state.clearSelection();
		doc.addStroke(makeStroke('s1', 390, 295));
		expect(draftCapture.captureSelectedOrStartDraft()).toBeNull();
		expect(state.mode).toBe('capture');
		expect(state.draftCaptureRect).not.toBeNull();

		const startX = state.draftCaptureRect!.x;
		draftCapture.nudgeDraftCapture(DRAFT_CAPTURE_STEP_PX, 0);
		expect(state.draftCaptureRect!.x).toBe(startX + DRAFT_CAPTURE_STEP_PX);

		const startW = state.draftCaptureRect!.width;
		draftCapture.resizeDraftCapture(DRAFT_CAPTURE_STEP_PX, 0);
		expect(state.draftCaptureRect!.width).toBe(startW + DRAFT_CAPTURE_STEP_PX);

		// Commit over stroke
		const committed = draftCapture.commitDraftCapture();
		expect(committed).not.toBeNull();
		expect(state.draftCaptureRect).toBeNull();

		// Empty area commit keeps draft box open and announces guidance
		doc.setStrokes([]);
		draftCapture.captureSelectedOrStartDraft();
		expect(draftCapture.commitDraftCapture()).toBeNull();
		expect(state.draftCaptureRect).not.toBeNull();
		expect(spies.announce).toHaveBeenLastCalledWith(
			'No strokes or image found in the capture box. Move or resize the box over math before running OCR.'
		);

		draftCapture.cancelDraftCapture();
		expect(state.draftCaptureRect).toBeNull();
	});

	it('clears a previously selected link when committing a capture group', () => {
		const { doc, state, draftCapture } = createHarness();
		doc.addStroke(makeStroke('s1', 300, 200));
		state.selectLink('link-1');
		expect(state.selectedLinkId).toBe('link-1');

		const group = draftCapture.createCaptureFromRect({ x: 250, y: 150, width: 200, height: 150 });
		expect(group).not.toBeNull();
		expect(state.selectedCaptureIds).toEqual([group!.id]);
		expect(state.selectedLinkId).toBeNull();
	});

	it('routes mode exits through exitMoveMode(false) and cancelLinkPicker(false) when starting a draft box', () => {
		const { state, draftCapture, spies } = createHarness();
		state.setMovingCaptureId('g1');

		draftCapture.captureSelectedOrStartDraft();

		expect(state.mode).toBe('capture');
		expect(spies.exitMoveMode).toHaveBeenCalledWith(false);
		expect(spies.cancelLinkPicker).toHaveBeenCalledWith(false);
	});
});
