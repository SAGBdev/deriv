import { vi } from 'vitest';
import { computeBounds } from '#lib/canvas/geometry.ts';
import type { Point, Stroke } from '#lib/canvas/types.ts';
import { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';
import type { ViewportRect } from './canvas-viewport-adapter.ts';
import type { CanvasControllerHost, CanvasImage, CaptureGroup } from './types.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

export function createTestStroke(
	id: string,
	x: number,
	y: number,
	points: Point[] = [
		{ x, y, pressure: 0.5 },
		{ x: x + 40, y: y + 10, pressure: 0.5 }
	]
): Stroke {
	return {
		id,
		points,
		bounds: computeBounds(points, 4),
		color: '#171614',
		baseWidth: 4
	};
}

export function createTestCaptureGroup(
	id: string,
	x: number,
	y: number,
	overrides?: Partial<CaptureGroup> & { width?: number; height?: number }
): CaptureGroup {
	const { width = 100, height = 60, rect, ...rest } = overrides ?? {};
	return {
		id,
		rect: rect ?? { x, y, width, height },
		modelLabel: 'Mock',
		modelOverride: null,
		latex: 'x',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		...rest
	};
}

export function createTestImage(
	id: string,
	x: number,
	y: number,
	overrides?: Partial<CanvasImage> & { width?: number; height?: number }
): CanvasImage {
	const { width = 100, height = 60, rect, ...rest } = overrides ?? {};
	return {
		id,
		rect: rect ?? { x, y, width, height },
		canvas: {} as HTMLCanvasElement,
		...rest
	};
}

export async function pasteTestImage(
	width = 240,
	height = 120,
	name = 'equation.png'
): Promise<void> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = '#171614';
	ctx.fillRect(24, Math.round(height / 2) - 4, Math.max(40, width - 48), 8);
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

export function dragCaptureBox(
	canvas: HTMLCanvasElement,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	pointerId = 50
): void {
	canvas.dispatchEvent(
		new PointerEvent('pointerdown', {
			button: 0,
			pointerId,
			clientX: x1,
			clientY: y1,
			bubbles: true
		})
	);
	canvas.dispatchEvent(
		new PointerEvent('pointermove', {
			button: 0,
			pointerId,
			clientX: x2,
			clientY: y2,
			bubbles: true
		})
	);
	canvas.dispatchEvent(
		new PointerEvent('pointerup', {
			button: 0,
			pointerId,
			clientX: x2,
			clientY: y2,
			bubbles: true
		})
	);
}

export function createMockControllerHost(
	overrides?: Partial<CanvasControllerHost>
): CanvasControllerHost {
	return {
		recognizeWithModel: vi.fn().mockResolvedValue({ latex: 'x', note: null }),
		getModelLabel: () => 'Mock',
		getActiveModelSummary: () => 'Mock',
		getResolvedTheme: () => 'light',
		isSettingsOpen: () => false,
		closeSettings: vi.fn(),
		isModalOpen: () => false,
		areSingleKeyShortcutsEnabled: () => true,
		requestClear: vi.fn(),
		toggleSidebar: vi.fn(),
		hasOpenNativeDialog: () => false,
		hasTextSelection: () => false,
		prefersReducedMotion: () => true,
		...overrides
	};
}

export interface MockWorkspaceRuntimeOptions {
	canvas?: Element | null;
	canvasRect?: ViewportRect;
	host?: Partial<CanvasControllerHost>;
	fitRectsResult?: { x: number; y: number; zoom: number } | null;
}

export function createMockWorkspaceRuntime(options: MockWorkspaceRuntimeOptions = {}) {
	const doc = new CanvasDocumentState();
	const state = new CanvasUiState();
	const canvasRect = options.canvasRect ?? { left: 0, top: 0, width: 800, height: 600 };

	const scheduleRender = vi.fn();
	const schedulePersist = vi.fn();
	const markStrokesDirty = vi.fn();
	const markStrokesDeleted = vi.fn();
	const markImagesDirty = vi.fn();
	const refreshCanvasRect = vi.fn();
	const fitRects = vi.fn(() => options.fitRectsResult ?? { x: 10, y: 20, zoom: 1.5 });
	const announce = vi.fn();
	const host = createMockControllerHost(options.host);

	const runtime: WorkspaceRuntime = {
		doc,
		state,
		viewport: {
			canvas: options.canvas ?? null,
			hasCanvas: () => true,
			refreshCanvasRect,
			getCanvasRect: () => canvasRect,
			getStageSize: () => ({ width: canvasRect.width, height: canvasRect.height }),
			fitRects,
			isEventTargetCanvas: () => false,
			scheduleRender
		},
		persistence: {
			schedulePersist,
			markStrokesDirty,
			markStrokesDeleted,
			markImagesDirty
		},
		host,
		announce
	};

	return {
		runtime,
		doc,
		state,
		spies: {
			scheduleRender,
			schedulePersist,
			markStrokesDirty,
			markStrokesDeleted,
			markImagesDirty,
			refreshCanvasRect,
			fitRects,
			announce,
			host
		}
	};
}
