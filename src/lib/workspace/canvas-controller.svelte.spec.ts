import { describe, expect, it, vi } from 'vitest';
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
		doc.captureGroups = [g1];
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
					comment: '',
					ocrNote: null
				}
			],
			links: [{ id: 'l-1', fromId: 'cap-1', toId: 'cap-2', label: '' }],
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
			expect(doc.links).toHaveLength(1);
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
			doc.captureGroups = [makeGroup('g1', 100, 100)];
			controller.setMode('select');
			controller.handlePointerMove(
				new PointerEvent('pointermove', { clientX: 120, clientY: 120, pointerId: 1 })
			);
			expect(controller.hasHoverTarget).toBe(true);

			controller.clearCanvas();
			expect(controller.hasHoverTarget).toBe(false);

			doc.captureGroups = [makeGroup('g2', 100, 100)];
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

	it('clears selectedLinkId when placing an image or committing a capture group', () => {
		const controller = makeController();
		const doc = getDoc(controller);
		const { cleanup } = attachTestCanvas(controller);
		try {
			const g1 = makeGroup('g1', 100, 100);
			const g2 = makeGroup('g2', 300, 100);
			doc.captureGroups = [g1, g2];
			doc.createLink('g1', 'g2');
			expect(doc.links).toHaveLength(1);

			// Select the link by clicking its midpoint in select mode
			controller.setMode('select');
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 260, clientY: 130 })
			);
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: 260, clientY: 130 })
			);
			expect(controller.hasSelection).toBe(true);

			// Placing an image replaces selection and clears selectedLinkId
			const imgCanvas = document.createElement('canvas');
			imgCanvas.width = 40;
			imgCanvas.height = 40;
			controller.importImageCanvas(imgCanvas);
			expect(controller.selectedImageIds).toHaveLength(1);
			controller.deleteSelectedCaptureGroups();
			expect(doc.images).toHaveLength(0);
			expect(doc.links).toHaveLength(1);

			// Re-select the link and create a capture group over a stroke
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 2, clientX: 260, clientY: 130 })
			);
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 2, clientX: 260, clientY: 130 })
			);
			doc.addStroke(makeStroke('s1', 500, 300));
			const created = getDraftCapture(controller).createCaptureFromRect({
				x: 490,
				y: 290,
				width: 100,
				height: 60
			});
			expect(created).not.toBeNull();
			controller.deleteSelectedCaptureGroups();
			expect(controller.captureGroups.some((g) => g.id === created!.id)).toBe(false);
			expect(doc.links).toHaveLength(1);
		} finally {
			controller.dispose();
			cleanup();
		}
	});

	it('cancels pending clipboard feedback timers on dispose', async () => {
		vi.useFakeTimers();
		const writeClipboardText = vi.fn().mockResolvedValue(undefined);
		const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
		const controller = makeController({ writeClipboardText });
		const doc = getDoc(controller);
		try {
			const g1 = makeGroup('g1', 100, 100);
			const g2 = makeGroup('g2', 300, 100);
			doc.captureGroups = [g1, g2];
			doc.createLink('g1', 'g2');
			const chain = controller.chains[0];

			// Positive check: feedback clears automatically after 1500ms when not disposed
			await controller.copyForLlm(controller.captureGroups[0]);
			await controller.copyChainOutput(chain);
			expect(controller.copiedCaptureId).toBe('g1');
			expect(controller.copiedChainId).toBe(chain.id);
			vi.advanceTimersByTime(1500);
			expect(controller.copiedCaptureId).toBeNull();
			expect(controller.copiedChainId).toBeNull();

			// Disposal check: both clipboard timers are cancelled in dispose()
			await controller.copyForLlm(controller.captureGroups[0]);
			await controller.copyChainOutput(chain);
			expect(writeClipboardText).toHaveBeenCalledTimes(4);
			expect(controller.copiedCaptureId).toBe('g1');
			expect(controller.copiedChainId).toBe(chain.id);

			clearTimeoutSpy.mockClear();
			controller.dispose();
			expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);

			// Advancing timers after dispose leaves state untouched
			vi.advanceTimersByTime(5000);
			expect(controller.copiedCaptureId).toBe('g1');
			expect(controller.copiedChainId).toBe(chain.id);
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
			doc.pushUndoSnapshot();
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
			const g1 = makeGroup('g1', 100, 100);
			const g2 = makeGroup('g2', 300, 100);
			doc.captureGroups = [g1, g2];
			doc.createLink('g1', 'g2');

			await controller.copyForLlm(controller.captureGroups[0]);
			await controller.copyChainOutput(controller.chains[0]);
			expect(announceSpy).toHaveBeenCalledWith('Could not copy to clipboard.');
			expect(controller.copiedCaptureId).toBeNull();
			expect(controller.copiedChainId).toBeNull();

			announceSpy.mockClear();
			await controller.importImageBlob(new Blob(['not-an-image'], { type: 'image/png' }));
			expect(announceSpy).toHaveBeenCalledWith('Could not load image.');
			expect(doc.images).toHaveLength(0);
		} finally {
			controller.dispose();
		}
	});
});

describe('CanvasController pointer cancellation (WCAG 2.5.2)', () => {
	it('defers link-picker actions to pointerup across mouse, touch, and pen and aborts on drag-away or pointercancel', () => {
		const controller = makeController();
		const doc = getDoc(controller);
		const { cleanup } = attachTestCanvas(controller);
		try {
			const g1 = makeGroup('g1', 60, 100);
			const g2 = makeGroup('g2', 260, 100);
			doc.captureGroups = [g1, g2];
			controller.toggleLinkPicker('g1');
			expect(controller.linkingFromCaptureId).toBe('g1');

			// Touch pointerdown on g2 must not complete linking before pointerup
			controller.handlePointerDown(
				new PointerEvent('pointerdown', {
					button: 0,
					pointerId: 1,
					pointerType: 'touch',
					clientX: 300,
					clientY: 130
				})
			);
			expect(controller.linkingFromCaptureId).toBe('g1');
			expect(doc.links).toHaveLength(0);

			// Sliding off g2 before pointerup aborts and keeps link picker active
			controller.handlePointerMove(
				new PointerEvent('pointermove', {
					button: 0,
					pointerId: 1,
					pointerType: 'touch',
					clientX: 500,
					clientY: 300
				})
			);
			controller.finishPointer(
				new PointerEvent('pointerup', {
					button: 0,
					pointerId: 1,
					pointerType: 'touch',
					clientX: 500,
					clientY: 300
				})
			);
			expect(controller.linkingFromCaptureId).toBe('g1');
			expect(doc.links).toHaveLength(0);

			// Pen pointercancel on g2 aborts cleanly
			controller.handlePointerDown(
				new PointerEvent('pointerdown', {
					button: 0,
					pointerId: 2,
					pointerType: 'pen',
					clientX: 300,
					clientY: 130
				})
			);
			controller.finishPointer(
				new PointerEvent('pointercancel', {
					button: 0,
					pointerId: 2,
					pointerType: 'pen',
					clientX: 300,
					clientY: 130
				})
			);
			expect(controller.linkingFromCaptureId).toBe('g1');
			expect(doc.links).toHaveLength(0);

			// Deliberate mouse tap on g2 completes link selection on pointerup
			controller.handlePointerDown(
				new PointerEvent('pointerdown', {
					button: 0,
					pointerId: 3,
					pointerType: 'mouse',
					clientX: 300,
					clientY: 130
				})
			);
			expect(doc.links).toHaveLength(0);
			controller.finishPointer(
				new PointerEvent('pointerup', {
					button: 0,
					pointerId: 3,
					pointerType: 'mouse',
					clientX: 300,
					clientY: 130
				})
			);
			expect(controller.linkingFromCaptureId).toBeNull();
			expect(doc.links).toHaveLength(1);

			// Re-open link picker: empty canvas press dragged past threshold aborts; tap cancels
			controller.toggleLinkPicker('g2');
			expect(controller.linkingFromCaptureId).toBe('g2');
			controller.handlePointerDown(
				new PointerEvent('pointerdown', {
					button: 0,
					pointerId: 4,
					pointerType: 'mouse',
					clientX: 550,
					clientY: 400
				})
			);
			expect(controller.linkingFromCaptureId).toBe('g2');
			controller.finishPointer(
				new PointerEvent('pointerup', {
					button: 0,
					pointerId: 4,
					pointerType: 'mouse',
					clientX: 600,
					clientY: 400
				})
			);
			expect(controller.linkingFromCaptureId).toBe('g2');

			controller.handlePointerDown(
				new PointerEvent('pointerdown', {
					button: 0,
					pointerId: 5,
					pointerType: 'mouse',
					clientX: 550,
					clientY: 400
				})
			);
			controller.finishPointer(
				new PointerEvent('pointerup', {
					button: 0,
					pointerId: 5,
					pointerType: 'mouse',
					clientX: 552,
					clientY: 401
				})
			);
			expect(controller.linkingFromCaptureId).toBeNull();
		} finally {
			controller.dispose();
			cleanup();
		}
	});

	it('defers link selection and empty-canvas clearing in select mode and restores prior selection on Escape or pointercancel during drag', () => {
		const controller = makeController();
		const doc = getDoc(controller);
		const { cleanup } = attachTestCanvas(controller);
		try {
			const g1 = makeGroup('g1', 100, 100);
			const g2 = makeGroup('g2', 300, 100);
			doc.captureGroups = [g1, g2];
			doc.createLink('g1', 'g2');
			controller.setMode('select');

			// pointerdown on link midpoint (260, 130) must not select link until pointerup
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 260, clientY: 130 })
			);
			expect(controller.hasSelection).toBe(false);
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: 260, clientY: 130 })
			);
			expect(controller.hasSelection).toBe(true);

			// pointerdown on empty canvas must not clear selection until pointerup within threshold
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 2, clientX: 600, clientY: 450 })
			);
			expect(controller.hasSelection).toBe(true);
			controller.finishPointer(
				new PointerEvent('pointerup', { button: 0, pointerId: 2, clientX: 640, clientY: 450 })
			);
			expect(controller.hasSelection).toBe(true);

			// Start dragging g1 while link is selected, then cancel with Escape -> restores geometry & prior link selection
			controller.handlePointerDown(
				new PointerEvent('pointerdown', { button: 0, pointerId: 3, clientX: 140, clientY: 130 })
			);
			expect(controller.selectedCaptureSet.has('g1')).toBe(true);
			controller.handlePointerMove(
				new PointerEvent('pointermove', { button: 0, pointerId: 3, clientX: 200, clientY: 180 })
			);
			expect(controller.captureGroups[0].rect.x).toBe(160);
			controller.handleKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));
			expect(controller.captureGroups[0].rect.x).toBe(100);
			expect(controller.captureGroups[0].rect.y).toBe(100);
			expect(controller.selectedCaptureSet.has('g1')).toBe(false);
			expect(controller.hasSelection).toBe(true);

			// Start handle drag on g2 while g1 is selected, then pointercancel -> restores g1 selection & geometry
			controller.selectCapture('g1');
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
		} finally {
			controller.dispose();
			cleanup();
		}
	});
});
