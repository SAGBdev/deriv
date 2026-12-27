import { afterEach, describe, expect, it, vi } from 'vitest';
import { CropInteractionController, DEFAULT_CROP_RECT } from './crop-controller.svelte.ts';

function createSurface(width = 400, height = 200, left = 50, top = 40) {
	const el = document.createElement('div');
	el.style.width = `${width}px`;
	el.style.height = `${height}px`;
	const rectSpy = vi
		.spyOn(el, 'getBoundingClientRect')
		.mockReturnValue(new DOMRect(left, top, width, height));
	document.body.appendChild(el);
	return { el, rectSpy };
}

function createManualRaf() {
	let nextId = 1;
	const pending = new Map<number, FrameRequestCallback>();
	const requestFrame = vi.fn((cb: FrameRequestCallback) => {
		const id = nextId++;
		pending.set(id, cb);
		return id;
	});
	const cancelFrame = vi.fn((id: number) => {
		pending.delete(id);
	});
	const flushAll = () => {
		const callbacks = [...pending.values()];
		pending.clear();
		for (const cb of callbacks) cb(performance.now());
	};
	return { requestFrame, cancelFrame, flushAll, pending };
}

function pointerEvent(
	type: string,
	init: Partial<PointerEventInit> & { clientX?: number; clientY?: number } = {}
): PointerEvent {
	return new PointerEvent(type, {
		button: 0,
		pointerId: 1,
		pointerType: 'mouse',
		bubbles: true,
		cancelable: true,
		...init
	});
}

describe('CropInteractionController', () => {
	const cleanupFns: Array<() => void> = [];

	afterEach(() => {
		while (cleanupFns.length > 0) {
			cleanupFns.pop()?.();
		}
		document.body.innerHTML = '';
	});

	it('draws, throttles moves with RAF, caches surface rect, and clears sub-threshold crops', () => {
		const raf = createManualRaf();
		const controller = new CropInteractionController({
			announce: vi.fn(),
			requestFrame: raf.requestFrame,
			cancelFrame: raf.cancelFrame
		});
		const { el: surface, rectSpy } = createSurface(400, 200, 50, 40);
		cleanupFns.push(controller.attachSurface(surface));
		rectSpy.mockClear();

		// Non-primary mouse button is ignored
		surface.dispatchEvent(pointerEvent('pointerdown', { button: 2, clientX: 100, clientY: 80 }));
		expect(controller.crop).toBeNull();
		expect(rectSpy).not.toHaveBeenCalled();

		// Primary draw caches surface rect on pointerdown only
		surface.dispatchEvent(pointerEvent('pointerdown', { clientX: 90, clientY: 60 }));
		expect(rectSpy).toHaveBeenCalledTimes(1);
		expect(controller.crop).toEqual({ x: 0.1, y: 0.1, width: 0, height: 0 });
		expect(controller.hasSelection).toBe(false);

		// Multiple moves coalesce into a single RAF callback with zero extra layout reads
		surface.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));
		surface.dispatchEvent(pointerEvent('pointermove', { clientX: 290, clientY: 180 }));
		expect(raf.requestFrame).toHaveBeenCalledTimes(1);
		expect(rectSpy).toHaveBeenCalledTimes(1);

		raf.flushAll();
		expect(controller.crop?.x).toBeCloseTo(0.1, 4);
		expect(controller.crop?.y).toBeCloseTo(0.1, 4);
		expect(controller.crop?.width).toBeCloseTo(0.5, 4);
		expect(controller.crop?.height).toBeCloseTo(0.6, 4);
		expect(controller.hasSelection).toBe(true);
		expect(controller.scrimPath).toContain('M0 0 H100 V100 H0 Z');

		surface.dispatchEvent(pointerEvent('pointerup', { clientX: 290, clientY: 180 }));
		expect(controller.cropWidthPct).toBe(50);
		expect(controller.cropHeightPct).toBe(60);

		// Sub-threshold click-drag clears crop on pointerup
		surface.dispatchEvent(pointerEvent('pointerdown', { clientX: 60, clientY: 50 }));
		surface.dispatchEvent(pointerEvent('pointerup', { clientX: 62, clientY: 51 }));
		expect(controller.crop).toBeNull();
		expect(controller.hasSelection).toBe(false);
	});

	it('moves an existing crop and resizes corners via startInteraction', () => {
		const raf = createManualRaf();
		const controller = new CropInteractionController({
			announce: vi.fn(),
			requestFrame: raf.requestFrame,
			cancelFrame: raf.cancelFrame
		});
		const { el: surface } = createSurface(400, 200, 0, 0);
		cleanupFns.push(controller.attachSurface(surface));

		controller.selectCenterCrop(false);
		expect(controller.crop).toEqual(DEFAULT_CROP_RECT);

		// Pointerdown inside existing crop initiates move
		surface.dispatchEvent(pointerEvent('pointerdown', { clientX: 200, clientY: 100 }));
		surface.dispatchEvent(pointerEvent('pointermove', { clientX: 240, clientY: 80 }));
		surface.dispatchEvent(pointerEvent('pointerup', { clientX: 240, clientY: 80 }));
		expect(controller.crop?.x).toBeCloseTo(0.2, 4);
		expect(controller.crop?.y).toBeCloseTo(0.0, 4);
		expect(controller.crop?.width).toBeCloseTo(0.8, 4);

		// Corner resize via startInteraction tolerates synthetic capture errors
		vi.spyOn(surface, 'setPointerCapture').mockImplementation(() => {
			throw new DOMException('Not supported', 'InvalidStateError');
		});
		controller.startInteraction('se', pointerEvent('pointerdown', { clientX: 400, clientY: 160 }));
		surface.dispatchEvent(pointerEvent('pointermove', { clientX: 300, clientY: 120 }));
		surface.dispatchEvent(pointerEvent('pointerup', { clientX: 300, clientY: 120 }));
		expect(controller.crop?.width).toBeCloseTo(0.55, 4);
		expect(controller.crop?.height).toBeCloseTo(0.6, 4);
	});

	it('cancels pending RAF and releases pointer capture on pointercancel, reset, and detach', () => {
		const raf = createManualRaf();
		const controller = new CropInteractionController({
			announce: vi.fn(),
			requestFrame: raf.requestFrame,
			cancelFrame: raf.cancelFrame
		});
		const { el: surface } = createSurface(400, 200, 0, 0);
		let captured = false;
		vi.spyOn(surface, 'setPointerCapture').mockImplementation(() => {
			captured = true;
		});
		vi.spyOn(surface, 'hasPointerCapture').mockImplementation(() => captured);
		const releaseSpy = vi.spyOn(surface, 'releasePointerCapture').mockImplementation(() => {
			captured = false;
		});
		const detach = controller.attachSurface(surface);

		// pointercancel discards pending move and cancels RAF
		surface.dispatchEvent(pointerEvent('pointerdown', { pointerId: 3, clientX: 40, clientY: 20 }));
		surface.dispatchEvent(
			pointerEvent('pointermove', { pointerId: 3, clientX: 300, clientY: 160 })
		);
		expect(raf.pending.size).toBe(1);
		surface.dispatchEvent(
			pointerEvent('pointercancel', { pointerId: 3, clientX: 300, clientY: 160 })
		);
		expect(raf.cancelFrame).toHaveBeenCalledTimes(1);
		expect(releaseSpy).toHaveBeenCalledWith(3);
		expect(controller.crop).toBeNull();

		// reset() cancels active drag and clears crop
		controller.selectCenterCrop(false);
		surface.dispatchEvent(
			pointerEvent('pointerdown', { pointerId: 4, clientX: 200, clientY: 100 })
		);
		surface.dispatchEvent(
			pointerEvent('pointermove', { pointerId: 4, clientX: 240, clientY: 100 })
		);
		controller.reset();
		expect(raf.cancelFrame).toHaveBeenCalledTimes(2);
		expect(releaseSpy).toHaveBeenCalledWith(4);
		expect(controller.crop).toBeNull();

		// Detaching removes listeners and cancels pending work
		surface.dispatchEvent(pointerEvent('pointerdown', { pointerId: 5, clientX: 40, clientY: 20 }));
		surface.dispatchEvent(
			pointerEvent('pointermove', { pointerId: 5, clientX: 280, clientY: 140 })
		);
		detach();
		expect(raf.cancelFrame).toHaveBeenCalledTimes(3);
		expect(releaseSpy).toHaveBeenCalledWith(5);

		controller.reset();
		surface.dispatchEvent(pointerEvent('pointerdown', { pointerId: 6, clientX: 40, clientY: 20 }));
		expect(controller.crop).toBeNull();
	});

	it('handles keyboard nudging, corner resizing, edge percent input, announcements, and focus callbacks', () => {
		const announce = vi.fn();
		const onFocusCropBox = vi.fn();
		const onFocusSelectButton = vi.fn();
		const controller = new CropInteractionController({
			announce,
			onFocusCropBox,
			onFocusSelectButton
		});

		controller.selectCenterCrop(true);
		expect(onFocusCropBox).toHaveBeenCalledTimes(1);
		expect(announce).toHaveBeenLastCalledWith(
			'Crop selection: left 10%, top 10%, width 80%, height 80%'
		);

		// Keyboard nudge requires target === currentTarget
		const cropBox = document.createElement('div');
		const child = document.createElement('button');
		cropBox.appendChild(child);
		const ignoredEvent = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
		Object.defineProperty(ignoredEvent, 'currentTarget', { value: cropBox });
		Object.defineProperty(ignoredEvent, 'target', { value: child });
		controller.handleCropBoxKeyDown(ignoredEvent);
		expect(controller.cropLeftPct).toBe(10);

		const nudgeRight = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
		Object.defineProperty(nudgeRight, 'currentTarget', { value: cropBox });
		Object.defineProperty(nudgeRight, 'target', { value: cropBox });
		controller.handleCropBoxKeyDown(nudgeRight);
		expect(controller.cropLeftPct).toBe(11);

		const nudgeDownLarge = new KeyboardEvent('keydown', {
			key: 'ArrowDown',
			shiftKey: true,
			cancelable: true
		});
		Object.defineProperty(nudgeDownLarge, 'currentTarget', { value: cropBox });
		Object.defineProperty(nudgeDownLarge, 'target', { value: cropBox });
		controller.handleCropBoxKeyDown(nudgeDownLarge);
		expect(controller.cropTopPct).toBe(15);

		// Corner resize stops propagation
		const resizeEv = new KeyboardEvent('keydown', {
			key: 'ArrowLeft',
			shiftKey: true,
			cancelable: true
		});
		const stopPropSpy = vi.spyOn(resizeEv, 'stopPropagation');
		controller.handleCornerKeyDown('se', resizeEv);
		expect(stopPropSpy).toHaveBeenCalledTimes(1);
		expect(controller.cropWidthPct).toBe(75);

		// Edge percent input updates valid numbers and ignores NaN (empty input)
		const input = document.createElement('input');
		input.type = 'number';
		input.value = '60';
		const inputEvent = new Event('input');
		Object.defineProperty(inputEvent, 'currentTarget', { value: input });
		controller.handleEdgePercentInput('width', inputEvent);
		expect(controller.cropWidthPct).toBe(60);

		input.value = '';
		const emptyEvent = new Event('input');
		Object.defineProperty(emptyEvent, 'currentTarget', { value: input });
		controller.handleEdgePercentInput('width', emptyEvent);
		expect(controller.cropWidthPct).toBe(60);

		// Delete clears crop and invokes focus callback
		const deleteEv = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
		Object.defineProperty(deleteEv, 'currentTarget', { value: cropBox });
		Object.defineProperty(deleteEv, 'target', { value: cropBox });
		controller.handleCropBoxKeyDown(deleteEv);
		expect(controller.crop).toBeNull();
		expect(onFocusSelectButton).toHaveBeenCalledTimes(1);
		expect(announce).toHaveBeenLastCalledWith('Crop cleared. Full image selected.');
	});
});
