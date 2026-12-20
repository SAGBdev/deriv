import { describe, expect, it, vi } from 'vitest';
import {
	CanvasViewportAdapter,
	type ViewportCanvasLike,
	type ViewportRect
} from './canvas-viewport-adapter.ts';

function makeFakeCanvas(initialRect: ViewportRect) {
	let currentRect = initialRect;
	const fakeCtx = {} as CanvasRenderingContext2D;
	const getBoundingClientRect = vi.fn(() => currentRect);
	const canvas: ViewportCanvasLike = {
		width: 0,
		height: 0,
		clientWidth: initialRect.width,
		clientHeight: initialRect.height,
		getBoundingClientRect,
		getContext: () => fakeCtx
	};
	return {
		canvas,
		fakeCtx,
		getBoundingClientRect,
		setRect: (next: ViewportRect) => {
			currentRect = next;
			canvas.clientWidth = next.width;
			canvas.clientHeight = next.height;
		}
	};
}

describe('CanvasViewportAdapter', () => {
	it('attaches canvas, caches DOMRect, invalidates on scroll/resize, and resizes backing store', () => {
		let resizeObserverCb: (() => void) | null = null;
		const disconnect = vi.fn();
		const listeners: Record<string, (() => void)[]> = { scroll: [], resize: [] };
		const pendingFrames: (() => void)[] = [];
		const renderFrame = vi.fn(() => false);
		const onViewportResize = vi.fn();

		const adapter = new CanvasViewportAdapter<ViewportCanvasLike>({
			renderFrame,
			onViewportResize,
			createResizeObserver: (cb) => {
				resizeObserverCb = cb;
				return { observe: vi.fn(), disconnect };
			},
			addWindowListener: (type, listener) => {
				listeners[type].push(listener);
			},
			removeWindowListener: (type, listener) => {
				listeners[type] = listeners[type].filter((fn) => fn !== listener);
			},
			getDevicePixelRatio: () => 2,
			requestFrame: (cb) => {
				pendingFrames.push(cb);
			}
		});

		const { canvas, getBoundingClientRect, setRect } = makeFakeCanvas({
			left: 10,
			top: 20,
			width: 800,
			height: 600
		});

		const onAttach = vi.fn();
		const onDetach = vi.fn();
		const detach = adapter.attachCanvas(canvas, { onAttach, onDetach });

		expect(onAttach).toHaveBeenCalledTimes(1);
		expect(getBoundingClientRect).toHaveBeenCalledTimes(1);
		expect(canvas.width).toBe(1600);
		expect(canvas.height).toBe(1200);
		expect(onViewportResize).toHaveBeenCalledWith(800, 600);

		// Repeated reads reuse cached rect
		expect(adapter.getCanvasRect()).toEqual({ left: 10, top: 20, width: 800, height: 600 });
		expect(adapter.getCanvasRect()).toEqual({ left: 10, top: 20, width: 800, height: 600 });
		expect(getBoundingClientRect).toHaveBeenCalledTimes(1);

		// Scroll invalidates cache so next read queries DOMRect once
		setRect({ left: 15, top: 25, width: 800, height: 600 });
		for (const listener of listeners.scroll) listener();
		expect(adapter.getCanvasRect()).toEqual({ left: 15, top: 25, width: 800, height: 600 });
		expect(getBoundingClientRect).toHaveBeenCalledTimes(2);

		// ResizeObserver updates dimensions and schedules render
		setRect({ left: 15, top: 25, width: 640, height: 480 });
		resizeObserverCb!();
		expect(canvas.width).toBe(1280);
		expect(canvas.height).toBe(960);
		expect(onViewportResize).toHaveBeenLastCalledWith(640, 480);

		// Coalesced rAF executes renderFrame once
		expect(pendingFrames).toHaveLength(1);
		pendingFrames.shift()!();
		expect(renderFrame).toHaveBeenCalledTimes(1);

		// Detach cleans up observer, listeners, and canvas reference
		detach();
		expect(onDetach).toHaveBeenCalledTimes(1);
		expect(disconnect).toHaveBeenCalledTimes(1);
		expect(listeners.scroll).toHaveLength(0);
		expect(listeners.resize).toHaveLength(0);
		expect(adapter.hasCanvas()).toBe(false);
	});

	it('schedules a follow-up frame when renderFrame returns true', () => {
		const pendingFrames: (() => void)[] = [];
		let framesLeft = 2;
		const renderFrame = vi.fn(() => {
			framesLeft -= 1;
			return framesLeft > 0;
		});

		const adapter = new CanvasViewportAdapter<ViewportCanvasLike>({
			renderFrame,
			createResizeObserver: () => ({ observe: vi.fn(), disconnect: vi.fn() }),
			addWindowListener: vi.fn(),
			removeWindowListener: vi.fn(),
			getDevicePixelRatio: () => 1,
			requestFrame: (cb) => {
				pendingFrames.push(cb);
			}
		});

		const { canvas } = makeFakeCanvas({ left: 0, top: 0, width: 400, height: 300 });
		const detach = adapter.attachCanvas(canvas);

		// First frame triggers a second frame
		expect(pendingFrames).toHaveLength(1);
		pendingFrames.shift()!();
		expect(renderFrame).toHaveBeenCalledTimes(1);
		expect(pendingFrames).toHaveLength(1);

		// Second frame settles
		pendingFrames.shift()!();
		expect(renderFrame).toHaveBeenCalledTimes(2);
		expect(pendingFrames).toHaveLength(0);

		detach();
	});
});
