import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { CanvasController } from './canvas-controller.svelte.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import type { CanvasDraftCaptureController } from './canvas-draft-capture.ts';
import * as storage from './storage.ts';
import {
	createMockControllerHost,
	createTestCaptureGroup,
	createTestStroke
} from './test-helpers.ts';

function getDoc(controller: CanvasController): CanvasDocumentState {
	return (controller as unknown as { doc: CanvasDocumentState }).doc;
}

function getDraftCapture(controller: CanvasController): CanvasDraftCaptureController {
	return (controller as unknown as { draftCapture: CanvasDraftCaptureController }).draftCapture;
}

function attachTestCanvas(controller: CanvasController, x = 0, y = 0) {
	const canvas = document.createElement('canvas');
	canvas.style.width = '800px';
	canvas.style.height = '600px';
	document.body.appendChild(canvas);
	const rectSpy = vi
		.spyOn(canvas, 'getBoundingClientRect')
		.mockReturnValue(new DOMRect(x, y, 800, 600));
	const detach = controller.attachCanvas(canvas);
	return {
		canvas,
		rectSpy,
		cleanup: () => {
			detach();
			canvas.remove();
		}
	};
}

vi.mock('./storage.ts', { spy: true });

beforeEach(() => {
	vi.spyOn(storage, 'loadCanvasState').mockResolvedValue(null);
	vi.spyOn(storage, 'saveCanvasState').mockResolvedValue(true);
	vi.spyOn(storage, 'saveCanvasImages').mockResolvedValue([]);
	vi.spyOn(storage, 'deleteCanvasImages').mockResolvedValue(undefined);
	vi.spyOn(storage, 'deleteCanvasDatabase').mockResolvedValue(undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
});

function makeStroke(id: string, x: number, y: number) {
	return createTestStroke(id, x, y, [
		{ x, y, pressure: 0.5 },
		{ x: x + 30, y: y + 15, pressure: 0.6 },
		{ x: x + 60, y: y + 20, pressure: 0.5 }
	]);
}

function makeGroup(id: string, x: number, y: number) {
	return createTestCaptureGroup(id, x, y, { width: 120, height: 60 });
}

function makeController(overrides?: {
	writeClipboardText?: (text: string) => Promise<void>;
	recognizeWithModel?: ReturnType<typeof createMockControllerHost>['recognizeWithModel'];
}) {
	return new CanvasController(createMockControllerHost(overrides));
}

describe('CanvasController drag commit', () => {
	it('preserves stroke identity and coordinates during group drag and commits once on pointerup with working undo/redo', () => {
		const controller = makeController();
		const doc = getDoc(controller);
		const g1 = makeGroup('g1', 100, 100);
		const insideStroke = makeStroke('s1', 110, 110);
		const outsideStroke = makeStroke('s2', 400, 400);
		doc.addCaptureGroup(g1);
		doc.setStrokes([insideStroke, outsideStroke], false);

		const origFirstX = insideStroke.points[0].x;
		const origFirstY = insideStroke.points[0].y;
		const origBoundsX = insideStroke.bounds.x;
		const origBoundsY = insideStroke.bounds.y;

		controller.startHandleDrag(
			new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100 }),
			controller.captureGroups[0]
		);

		// Multiple pointermoves must NOT mutate stroke points/bounds or replace stroke object identity
		for (let i = 1; i <= 10; i++) {
			controller.moveHandleDrag(
				new PointerEvent('pointermove', {
					button: 0,
					pointerId: 1,
					clientX: 100 + i * 10,
					clientY: 100 + i * 5
				})
			);
			expect(doc.strokes[0]).toBe(insideStroke);
			expect(doc.strokes[0].points[0].x).toBe(origFirstX);
			expect(doc.strokes[0].points[0].y).toBe(origFirstY);
			expect(doc.strokes[0].bounds.x).toBe(origBoundsX);
			expect(doc.strokes[0].bounds.y).toBe(origBoundsY);
			expect(controller.captureGroups[0].rect.x).toBe(100 + i * 10);
		}

		// Commit on pointerup translates points and bounds once
		controller.finishHandleDrag(
			new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: 200, clientY: 150 })
		);

		expect(doc.strokes[0].points[0].x).toBe(origFirstX + 100);
		expect(doc.strokes[0].points[0].y).toBe(origFirstY + 50);
		expect(doc.strokes[0].bounds.x).toBe(origBoundsX + 100);
		expect(doc.strokes[0].bounds.y).toBe(origBoundsY + 50);
		// Outside stroke unaffected
		expect(doc.strokes[1].points[0].x).toBe(400);

		// Undo restores exact original stroke coordinates and capture rect
		controller.undo();
		expect(doc.strokes[0].points[0].x).toBe(origFirstX);
		expect(doc.strokes[0].points[0].y).toBe(origFirstY);
		expect(controller.captureGroups[0].rect.x).toBe(100);

		// Redo restores exact committed coordinates
		controller.redo();
		expect(doc.strokes[0].points[0].x).toBe(origFirstX + 100);
		expect(doc.strokes[0].points[0].y).toBe(origFirstY + 50);
		expect(controller.captureGroups[0].rect.x).toBe(200);
	});
});

describe('CanvasController bounding rect caching and idle pointer short-circuit', () => {
	it('short-circuits idle pointer moves in non-hover modes and caches rect across active strokes and wheel zooms', () => {
		const controller = makeController();
		const { rectSpy, cleanup } = attachTestCanvas(controller, 10, 20);
		try {
			// Initial resizeCanvas called getBoundingClientRect once
			expect(rectSpy).toHaveBeenCalledTimes(1);
			rectSpy.mockClear();

			// Idle pointer moves in write mode must not query getBoundingClientRect
			window.dispatchEvent(new Event('scroll'));
			for (let i = 0; i < 10; i++) {
				controller.handlePointerMove(
					new PointerEvent('pointermove', {
						clientX: 50 + i * 5,
						clientY: 60 + i * 5,
						pointerId: 1
					})
				);
			}
			expect(rectSpy).not.toHaveBeenCalled();

			// Start drawing gesture: refreshes rect once at pointerdown
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100 })
			);
			expect(rectSpy).toHaveBeenCalledTimes(1);

			// Subsequent moves and mismatched pointerIds reuse cached rect (0 extra calls)
			for (let i = 1; i <= 10; i++) {
				controller.handlePointerMove(
					new PointerEvent('pointermove', {
						button: 0,
						pointerId: 1,
						clientX: 100 + i * 8,
						clientY: 100 + i * 4
					})
				);
				controller.handlePointerMove(
					new PointerEvent('pointermove', {
						button: 0,
						pointerId: 99,
						clientX: 200,
						clientY: 200
					})
				);
			}
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: 180, clientY: 140 })
			);
			expect(rectSpy).toHaveBeenCalledTimes(1);

			// Wheel reuses cached rect until invalidated by scroll or resize
			controller.handleWheel(new WheelEvent('wheel', { clientX: 200, clientY: 200, deltaY: -100 }));
			expect(rectSpy).toHaveBeenCalledTimes(1);

			window.dispatchEvent(new Event('resize'));
			controller.handleWheel(new WheelEvent('wheel', { clientX: 200, clientY: 200, deltaY: -100 }));
			expect(rectSpy).toHaveBeenCalledTimes(2);
		} finally {
			controller.dispose();
			cleanup();
		}
	});
});

describe('CanvasController non-blocking image import', () => {
	it('places an imported canvas immediately before async storage compression finishes and stores blob in registry', async () => {
		const controller = makeController();
		const src = document.createElement('canvas');
		src.width = 120;
		src.height = 80;
		const ctx = src.getContext('2d')!;
		ctx.fillStyle = '#ffffff';
		ctx.fillRect(0, 0, 120, 80);

		controller.importImageCanvas(src);

		const doc = getDoc(controller);

		// Immediately placed, selected, and undoable synchronously
		expect(doc.images).toHaveLength(1);
		expect(controller.selectedImageIds).toEqual([doc.images[0].id]);
		expect(controller.undoCount).toBe(1);

		// Background compression stores the compressed blob in the registry without mutating the image
		await vi.waitFor(() => {
			expect(doc.getImageBlob(doc.images[0].id)).toBeInstanceOf(Blob);
		});

		controller.dispose();
	});
});

describe('CanvasController non-blocking workspace restore', () => {
	it('restores strokes, camera, captures, links, and image placeholders before image decodes resolve and preserves early strokes', async () => {
		// Create a real PNG blob for createImageBitmap
		const imgCanvas = document.createElement('canvas');
		imgCanvas.width = 20;
		imgCanvas.height = 10;
		const imgBlob = await new Promise<Blob>((resolve) =>
			imgCanvas.toBlob((b) => resolve(b!), 'image/png')
		);
		const offscreenBlob = new Blob([imgBlob], { type: 'image/png' });

		const savedStroke = makeStroke('saved-s1', 40, 40);
		const loadSpy = vi.spyOn(storage, 'loadCanvasState').mockResolvedValue({
			camera: { x: 15, y: 25, zoom: 1.25 },
			strokes: [savedStroke],
			captures: [
				{
					id: 'cap-1',
					rect: { x: 30, y: 30, width: 120, height: 70 },
					modelLabel: 'Mock',
					modelOverride: null,
					latex: 'x^2',
					ocrNote: null
				}
			],
			images: [
				{ id: 'img-visible', rect: { x: 50, y: 50, width: 160, height: 100 }, blob: imgBlob },
				{
					id: 'img-offscreen',
					rect: { x: 4000, y: 4000, width: 160, height: 100 },
					blob: offscreenBlob
				}
			],
			updatedAt: Date.now()
		});

		const origCreateImageBitmap = window.createImageBitmap.bind(window);
		let releaseDecode!: () => void;
		const decodeGate = new Promise<void>((resolve) => {
			releaseDecode = resolve;
		});
		const bitmapSpy = vi
			.spyOn(window, 'createImageBitmap')
			.mockImplementation(async (...args: Parameters<typeof window.createImageBitmap>) => {
				await decodeGate;
				return origCreateImageBitmap(...args);
			});

		const controller = makeController();
		const doc = getDoc(controller);
		const canvas = document.createElement('canvas');
		canvas.style.width = '800px';
		canvas.style.height = '600px';
		document.body.appendChild(canvas);
		vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
		const detach = controller.attachCanvas(canvas);

		try {
			// Restores strokes, camera, captures, links, and image placeholders while decode is still pending
			await vi.waitFor(() => {
				expect(controller.strokeCount).toBe(1);
			});
			expect(controller.camera).toEqual({ x: 15, y: 25, zoom: 1.25 });
			expect(controller.captureGroups).toHaveLength(1);
			expect(doc.images).toHaveLength(2);
			expect(doc.images[0].canvas).toBeUndefined();
			expect(doc.images[1].canvas).toBeUndefined();
			expect(doc.getImageBlob('img-visible')).toBe(imgBlob);
			expect(doc.getImageBlob('img-offscreen')).toBe(offscreenBlob);

			// Drawing immediately while image decode is pending keeps all restored content + new stroke
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 7, clientX: 200, clientY: 200 })
			);
			controller.handlePointerMove(
				new PointerEvent('pointermove', { button: 0, pointerId: 7, clientX: 240, clientY: 220 })
			);
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 7, clientX: 240, clientY: 220 })
			);
			expect(controller.strokeCount).toBe(2);
			expect(controller.captureGroups).toHaveLength(1);
			expect(doc.images).toHaveLength(2);

			// Only the visible image queued a decode; offscreen image did not
			expect(bitmapSpy).toHaveBeenCalledTimes(1);
			expect(bitmapSpy).toHaveBeenCalledWith(imgBlob, { imageOrientation: 'from-image' });

			// Releasing decode hydrates only the visible image
			releaseDecode();
			await vi.waitFor(() => {
				expect(doc.images[0].canvas).toBeDefined();
			});
			expect(doc.images[1].canvas).toBeUndefined();
		} finally {
			releaseDecode();
			detach();
			controller.dispose();
			canvas.remove();
			bitmapSpy.mockRestore();
			loadSpy.mockRestore();
		}
	});
});

describe('CanvasController state-drift regressions', () => {
	it('resets hoveredCaptureId (hasHoverTarget) on clearCanvas and clearAllData', async () => {
		const controller = makeController();
		const doc = getDoc(controller);
		const { cleanup } = attachTestCanvas(controller);
		try {
			doc.addCaptureGroup(makeGroup('g1', 100, 100));
			controller.setMode('select');
			controller.handlePointerMove(
				new PointerEvent('pointermove', { clientX: 120, clientY: 120, pointerId: 1 })
			);
			expect(controller.hasHoverTarget).toBe(true);

			controller.clearCanvas();
			expect(controller.hasHoverTarget).toBe(false);

			doc.addCaptureGroup(makeGroup('g2', 100, 100));
			controller.handlePointerMove(
				new PointerEvent('pointermove', { clientX: 120, clientY: 120, pointerId: 1 })
			);
			expect(controller.hasHoverTarget).toBe(true);

			await controller.clearAllData();
			expect(controller.hasHoverTarget).toBe(false);
		} finally {
			controller.dispose();
			cleanup();
		}
	});

	it('cancels pending clipboard feedback timer on dispose', async () => {
		vi.useFakeTimers();
		const writeClipboardText = vi.fn().mockResolvedValue(undefined);
		const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
		const controller = makeController({ writeClipboardText });
		const doc = getDoc(controller);
		try {
			doc.addCaptureGroup(makeGroup('g1', 100, 100));

			await controller.copyForLlm(controller.captureGroups[0]);
			expect(controller.copiedCaptureId).toBe('g1');
			vi.advanceTimersByTime(1500);
			expect(controller.copiedCaptureId).toBeNull();

			await controller.copyForLlm(controller.captureGroups[0]);
			expect(writeClipboardText).toHaveBeenCalledTimes(2);
			expect(controller.copiedCaptureId).toBe('g1');

			clearTimeoutSpy.mockClear();
			controller.dispose();
			expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

			vi.advanceTimersByTime(5000);
			expect(controller.copiedCaptureId).toBe('g1');
		} finally {
			clearTimeoutSpy.mockRestore();
			vi.useRealTimers();
		}
	});

	it('aborts in-flight OCR when undoing removes a capture and clears stuck isRecognizing on snapshot restore', async () => {
		let receivedSignal: AbortSignal | undefined;
		let rejectRecognize!: (err: unknown) => void;
		const recognizeWithModel: ReturnType<typeof createMockControllerHost>['recognizeWithModel'] =
			vi.fn((_input, _override, options?: { signal?: AbortSignal }) => {
				receivedSignal = options?.signal;
				return new Promise<never>((_resolve, reject) => {
					rejectRecognize = reject;
				});
			});
		const controller = makeController({ recognizeWithModel });
		const doc = getDoc(controller);
		const { cleanup } = attachTestCanvas(controller);
		try {
			doc.addStroke(makeStroke('s1', 100, 100));
			const created = getDraftCapture(controller).createCaptureFromRect({
				x: 90,
				y: 90,
				width: 100,
				height: 60
			});
			expect(created).not.toBeNull();
			expect(controller.captureGroups[0].isRecognizing).toBe(true);

			await vi.waitFor(() => {
				expect(receivedSignal).toBeDefined();
			});

			// Push a snapshot while OCR is still running, then undo twice back to before capture creation
			doc.pushUndoSnapshot();
			controller.undo();
			expect(controller.captureGroups[0].isRecognizing).toBe(false);
			expect(controller.captureGroups[0].ocrProgress).toBeNull();

			controller.undo();
			expect(controller.captureGroups).toHaveLength(0);
			expect(receivedSignal?.aborted).toBe(true);

			rejectRecognize(new DOMException('Aborted', 'AbortError'));
			await Promise.resolve();
		} finally {
			controller.dispose();
			cleanup();
		}
	});

	it('catches corrupt image decode rejections and denied clipboard writes with user announcements', async () => {
		const writeClipboardText = vi.fn().mockRejectedValue(new Error('Permission denied'));
		const controller = makeController({ writeClipboardText });
		const doc = getDoc(controller);
		const announceSpy = vi.spyOn(controller, 'announce');
		try {
			doc.addCaptureGroup(makeGroup('g1', 100, 100));

			await controller.copyForLlm(controller.captureGroups[0]);
			expect(announceSpy).toHaveBeenCalledWith('Could not copy to clipboard.');
			expect(controller.copiedCaptureId).toBeNull();

			announceSpy.mockClear();
			await controller.importImageBlob(new Blob(['not-an-image'], { type: 'image/png' }));
			expect(announceSpy).toHaveBeenCalledWith('Could not load image.');
			expect(doc.images).toHaveLength(0);
		} finally {
			controller.dispose();
		}
	});

	it('reorders open captures skipping unlisted ones and copies ready LaTeX in current order', async () => {
		const writeClipboardText = vi.fn().mockResolvedValue(undefined);
		const controller = makeController({ writeClipboardText });
		const doc = getDoc(controller);
		try {
			doc.applyRestoredState({
				strokes: [],
				images: [],
				captureGroups: [
					createTestCaptureGroup('g1', 0, 0, { latex: 'a = 1' }),
					createTestCaptureGroup('hidden', 100, 0, { latex: 'h = 0' }),
					createTestCaptureGroup('g2', 200, 0, { latex: 'b = 2' }),
					createTestCaptureGroup('err', 300, 0, { latex: 'e = 3', ocrError: 'fail' }),
					createTestCaptureGroup('busy', 400, 0, { latex: 'p = 4', isRecognizing: true })
				]
			});
			controller.toggleCapturePopover('g1');
			controller.toggleCapturePopover('g2');
			controller.toggleCapturePopover('err');
			controller.toggleCapturePopover('busy');

			expect(await controller.copyAllForLlm()).toBe(true);
			expect(writeClipboardText).toHaveBeenLastCalledWith('$$\na = 1\n$$\n\n$$\nb = 2\n$$');

			resetAnnouncer();
			expect(controller.reorderCapture('g1', 'up')).toBe(false);
			expect(announcer.politeMessage).toBe('');
			expect(controller.reorderCapture('g2', 'up')).toBe(true);
			expect(doc.captureGroups.map((g) => g.id)).toEqual(['g2', 'hidden', 'g1', 'err', 'busy']);
			expect(announcer.politeMessage).toBe('Moved capture up to position 1 of 4.');

			expect(await controller.copyAllForLlm()).toBe(true);
			expect(writeClipboardText).toHaveBeenLastCalledWith('$$\nb = 2\n$$\n\n$$\na = 1\n$$');

			controller.undo();
			expect(doc.captureGroups.map((g) => g.id)).toEqual(['g1', 'hidden', 'g2', 'err', 'busy']);

			resetAnnouncer();
			expect(controller.reorderCapture('g1', 'down')).toBe(true);
			expect(doc.captureGroups.map((g) => g.id)).toEqual(['g2', 'hidden', 'g1', 'err', 'busy']);
			expect(announcer.politeMessage).toBe('Moved capture down to position 2 of 4.');

			resetAnnouncer();
			expect(controller.reorderCapture('busy', 'down')).toBe(false);
			expect(announcer.politeMessage).toBe('');

			writeClipboardText.mockRejectedValueOnce(new Error('Denied'));
			expect(await controller.copyAllForLlm()).toBe(false);
		} finally {
			controller.dispose();
		}
	});
});

describe('CanvasController pointer cancellation (WCAG 2.5.2)', () => {
	it('defers empty-canvas clearing in select mode and restores prior selection on Escape or pointercancel during drag', () => {
		const controller = makeController();
		const doc = getDoc(controller);
		const { cleanup } = attachTestCanvas(controller);
		try {
			const g1 = makeGroup('g1', 100, 100);
			const g2 = makeGroup('g2', 300, 100);
			doc.addCaptureGroup(g1);
			doc.addCaptureGroup(g2);
			controller.setMode('select');
			controller.selectCapture('g1');

			// pointerdown on empty canvas must not clear selection until pointerup within threshold
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 2, clientX: 600, clientY: 450 })
			);
			expect(controller.hasSelection).toBe(true);
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 2, clientX: 640, clientY: 450 })
			);
			expect(controller.hasSelection).toBe(true);

			// Start handle drag on g2 while g1 is selected, then pointercancel -> restores g1 selection & geometry
			controller.startHandleDrag(
				new PointerEvent('pointerdown', { button: 0, pointerId: 4, clientX: 340, clientY: 130 }),
				controller.captureGroups[1]
			);
			expect(controller.selectedCaptureSet.has('g2')).toBe(true);
			controller.moveHandleDrag(
				new PointerEvent('pointermove', { button: 0, pointerId: 4, clientX: 390, clientY: 170 })
			);
			expect(controller.captureGroups[1].rect.x).toBe(350);
			controller.finishHandleDrag(
				new PointerEvent('pointercancel', { button: 0, pointerId: 4, clientX: 390, clientY: 170 })
			);
			expect(controller.captureGroups[1].rect.x).toBe(300);
			expect(controller.captureGroups[1].rect.y).toBe(100);
			expect(controller.selectedCaptureSet.has('g1')).toBe(true);
			expect(controller.selectedCaptureSet.has('g2')).toBe(false);

			// Escape during canvas drag restores prior selection and geometry
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 5, clientX: 340, clientY: 130 })
			);
			controller.handlePointerMove(
				new PointerEvent('pointermove', { button: 0, pointerId: 5, clientX: 380, clientY: 150 })
			);
			expect(controller.captureGroups[1].rect.x).toBe(340);
			controller.handleKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));
			expect(controller.captureGroups[1].rect.x).toBe(300);
			expect(controller.selectedCaptureSet.has('g1')).toBe(true);
			expect(controller.selectedCaptureSet.has('g2')).toBe(false);
		} finally {
			controller.dispose();
			cleanup();
		}
	});
});

describe('CanvasController image persistence cleanup', () => {
	it('deletes the image blob from storage on single-image deleteImage', async () => {
		const deleteImagesSpy = vi.spyOn(storage, 'deleteCanvasImages').mockResolvedValue(undefined);
		const controller = makeController();
		const doc = getDoc(controller);
		try {
			doc.addImage({ id: 'img-del-1', rect: { x: 10, y: 10, width: 100, height: 80 } });
			doc.setImageBlob('img-del-1', new Blob([new Uint8Array(64)], { type: 'image/webp' }));

			controller.deleteImage('img-del-1');

			await vi.waitFor(() => {
				expect(deleteImagesSpy).toHaveBeenCalledWith(['img-del-1']);
			});
			expect(doc.images).toHaveLength(0);
		} finally {
			controller.dispose();
			deleteImagesSpy.mockRestore();
		}
	});

	it('drops an in-flight image decode if clearAllData runs before decoding resolves', async () => {
		const deleteDbSpy = vi.spyOn(storage, 'deleteCanvasDatabase').mockResolvedValue(undefined);
		const controller = makeController();
		const doc = getDoc(controller);
		let resolveDecode!: (canvas: HTMLCanvasElement) => void;
		const decodePromise = new Promise<HTMLCanvasElement>((resolve) => {
			resolveDecode = resolve;
		});
		const mediaRuntime = (
			controller as unknown as {
				mediaRuntime: { decodeImage: (blob: Blob) => Promise<HTMLCanvasElement> };
			}
		).mediaRuntime;
		vi.spyOn(mediaRuntime, 'decodeImage').mockReturnValue(decodePromise);

		try {
			const importPromise = controller.importImageBlob(new Blob(['img'], { type: 'image/png' }));
			await controller.clearAllData();

			const fakeCanvas = document.createElement('canvas');
			fakeCanvas.width = 100;
			fakeCanvas.height = 80;
			resolveDecode(fakeCanvas);
			await importPromise;

			expect(doc.images).toHaveLength(0);
		} finally {
			controller.dispose();
			deleteDbSpy.mockRestore();
		}
	});
});
