import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { clearCanvasState } from '#lib/workspace/storage.ts';
import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
import { resetSharedOcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
import type { OnnxWorkerRequest, OnnxWorkerResponse } from '#lib/ocr/onnx.worker.ts';
import '#lib/styles/tokens.css';
import '#lib/styles/primitives.css';
import AppPage from '../../routes/+page.svelte';
import SimplePage from '../../routes/simple/+page.svelte';

class MockBrowserWorker {
	static instances: MockBrowserWorker[] = [];
	static autoRespond = true;

	private messageListeners = new Set<(event: MessageEvent<OnnxWorkerResponse>) => void>();
	public posted: OnnxWorkerRequest[] = [];
	public terminated = false;

	constructor() {
		MockBrowserWorker.instances.push(this);
	}

	postMessage(message: OnnxWorkerRequest): void {
		this.posted.push(message);
		if (MockBrowserWorker.autoRespond && message.type === 'recognize') {
			queueMicrotask(() => {
				if (this.terminated) return;
				const event = {
					data: {
						type: 'result',
						id: message.id,
						rawText: 'x^2 + y^2 = r^2',
						device: 'wasm'
					}
				} as MessageEvent<OnnxWorkerResponse>;
				for (const listener of this.messageListeners) {
					listener(event);
				}
			});
		}
	}

	addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
		if (type === 'message' && typeof listener === 'function') {
			this.messageListeners.add(listener);
		}
	}

	removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
		if (type === 'message' && typeof listener === 'function') {
			this.messageListeners.delete(listener);
		}
	}

	terminate(): void {
		this.terminated = true;
	}
}

async function pasteTestImage(width = 240, height = 120, name = 'eq.png') {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = '#111111';
	ctx.fillRect(12, 12, width - 24, height - 24);
	const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
	const file = new File([blob], name, { type: 'image/png' });
	const dt = new DataTransfer();
	dt.items.add(file);
	window.dispatchEvent(
		new ClipboardEvent('paste', {
			clipboardData: dt,
			bubbles: true,
			cancelable: true
		})
	);
}

describe('shared ONNX worker lifecycle across /simple and /', () => {
	const originalWorker = globalThis.Worker;

	beforeEach(async () => {
		localStorage.clear();
		await clearCanvasState();
		resetAnnouncer();
		resetSharedOcrSettingsStore();
		MockBrowserWorker.instances = [];
		MockBrowserWorker.autoRespond = true;
		Object.defineProperty(globalThis, 'Worker', {
			value: MockBrowserWorker,
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		resetSharedOcrSettingsStore();
		Object.defineProperty(globalThis, 'Worker', {
			value: originalWorker,
			configurable: true,
			writable: true
		});
	});

	it('reuses a single Worker instance across repeated /simple <-> / navigations and cancels pending jobs on unmount', async () => {
		await page.viewport(1280, 800);
		await render(LiveAnnouncer);

		// 1. Mount /simple and run ONNX OCR
		const simple1 = await render(SimplePage);
		await pasteTestImage();
		await page.getByRole('button', { name: 'Recognize full image' }).click();
		await expect.poll(() => MockBrowserWorker.instances.length).toBe(1);
		await expect.poll(() => simple1.container.querySelector('.math-preview .katex')).not.toBeNull();
		await simple1.unmount();

		// Worker remains warm (not terminated) when switching routes
		expect(MockBrowserWorker.instances).toHaveLength(1);
		expect(MockBrowserWorker.instances[0].terminated).toBe(false);

		// 2. Mount /app, start an in-flight ONNX OCR capture, and unmount before it completes
		MockBrowserWorker.autoRespond = false;
		const app1 = await render(AppPage);
		await pasteTestImage(320, 180, 'app-eq.png');
		await expect.element(page.getByRole('button', { name: 'Clear' })).toBeEnabled();

		await page.getByRole('button', { name: 'Capture' }).click();
		const stageRect = document.querySelector('.canvas-stage')!.getBoundingClientRect();
		const cx = stageRect.left + stageRect.width / 2;
		const cy = stageRect.top + stageRect.height / 2;
		const canvasEl = document.querySelector('canvas')!;
		canvasEl.dispatchEvent(
			new PointerEvent('pointerdown', {
				clientX: cx - 80,
				clientY: cy - 40,
				button: 0,
				pointerId: 91,
				bubbles: true
			})
		);
		canvasEl.dispatchEvent(
			new PointerEvent('pointermove', {
				clientX: cx + 80,
				clientY: cy + 40,
				button: 0,
				pointerId: 91,
				bubbles: true
			})
		);
		canvasEl.dispatchEvent(
			new PointerEvent('pointerup', {
				clientX: cx + 80,
				clientY: cy + 40,
				button: 0,
				pointerId: 91,
				bubbles: true
			})
		);

		await expect
			.poll(
				() => MockBrowserWorker.instances[0].posted.filter((m) => m.type === 'recognize').length
			)
			.toBe(2);
		expect(MockBrowserWorker.instances).toHaveLength(1);

		// Unmounting /app cancels the in-flight capture job without terminating the shared worker
		await app1.unmount();
		expect(MockBrowserWorker.instances[0].posted.some((m) => m.type === 'cancel')).toBe(true);
		expect(MockBrowserWorker.instances[0].terminated).toBe(false);

		// 3. Mount /simple again and run ONNX OCR — still the exact same single Worker instance
		MockBrowserWorker.autoRespond = true;
		const simple2 = await render(SimplePage);
		await pasteTestImage();
		await page.getByRole('button', { name: 'Recognize full image' }).click();
		await expect.poll(() => simple2.container.querySelector('.math-preview .katex')).not.toBeNull();
		expect(MockBrowserWorker.instances).toHaveLength(1);
		expect(MockBrowserWorker.instances[0].terminated).toBe(false);

		await simple2.unmount();
	});
});
