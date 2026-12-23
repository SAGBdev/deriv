import { describe, expect, it, vi } from 'vitest';
import { CanvasDraftCaptureController, DRAFT_CAPTURE_STEP_PX } from './canvas-draft-capture.ts';
import { createMockWorkspaceRuntime, createTestStroke } from './test-helpers.ts';

function createHarness(prefersReducedMotion = true) {
	const base = createMockWorkspaceRuntime({
		host: { prefersReducedMotion: () => prefersReducedMotion }
	});
	const runCaptureGroup = vi.fn(() => Promise.resolve());
	const exitMoveMode = vi.fn();
	const cancelLinkPicker = vi.fn();

	const draftCapture = new CanvasDraftCaptureController({
		...base.runtime,
		runCaptureGroup,
		exitMoveMode,
		cancelLinkPicker
	});

	return {
		doc: base.doc,
		state: base.state,
		draftCapture,
		spies: {
			scheduleRender: base.spies.scheduleRender,
			schedulePersist: base.spies.schedulePersist,
			runCaptureGroup,
			announce: base.spies.announce,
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
		doc.addStroke(createTestStroke('s1', 300, 200));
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
		const nowSpy = vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1020);
		try {
			const { doc, draftCapture } = createHarness(false);
			doc.addStroke(createTestStroke('s1', 100, 100));
			const first = draftCapture.createCaptureFromRect({ x: 80, y: 80, width: 120, height: 100 });
			doc.addStroke(createTestStroke('s2', 300, 100));
			const second = draftCapture.createCaptureFromRect({
				x: 280,
				y: 80,
				width: 120,
				height: 100
			});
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
		doc.addStroke(createTestStroke('s1', 390, 295));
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
		doc.addStroke(createTestStroke('s1', 300, 200));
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
