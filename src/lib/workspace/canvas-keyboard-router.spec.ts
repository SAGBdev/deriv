import { describe, expect, it, vi } from 'vitest';
import { DRAFT_CAPTURE_STEP_PX } from './canvas-draft-capture.ts';
import {
	handleKeyDown,
	handleKeyUp,
	handleWindowBlur,
	type KeyboardRouterRuntime
} from './canvas-keyboard-router.ts';
import { createMockWorkspaceRuntime } from './test-helpers.ts';
import type { WorkspaceMode } from './types.ts';

function makeKeyEvent(
	key: string,
	overrides: Partial<{
		code: string;
		ctrlKey: boolean;
		metaKey: boolean;
		shiftKey: boolean;
		altKey: boolean;
		target: EventTarget | null;
	}> = {}
): KeyboardEvent {
	return {
		key,
		code: overrides.code ?? '',
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		altKey: false,
		target: null,
		preventDefault: vi.fn(),
		...overrides
	} as unknown as KeyboardEvent;
}

function createHarness() {
	let modalOpen = false;
	let nativeDialogOpen = false;
	let settingsOpen = false;

	const base = createMockWorkspaceRuntime({
		host: {
			isSettingsOpen: () => settingsOpen,
			closeSettings: vi.fn(() => {
				settingsOpen = false;
			}),
			isModalOpen: () => modalOpen,
			hasOpenNativeDialog: () => nativeDialogOpen
		}
	});
	const copySelection = vi.spyOn(base.doc, 'copySelection');
	const setMode = vi.fn((mode: WorkspaceMode) => base.state.setMode(mode));

	const rt: KeyboardRouterRuntime = {
		...base.runtime,
		camera: {
			panBy: vi.fn(),
			zoomIn: vi.fn(),
			zoomOut: vi.fn(),
			resetView: vi.fn(),
			fitAllContent: vi.fn()
		},
		draftCapture: {
			captureSelectedOrStartDraft: vi.fn(),
			nudgeDraftCapture: vi.fn(),
			resizeDraftCapture: vi.fn(),
			commitDraftCapture: vi.fn(),
			cancelDraftCapture: vi.fn()
		},
		selection: {
			setMode,
			nudgeCapture: vi.fn(),
			nudgeImage: vi.fn(),
			exitMoveMode: vi.fn(),
			cancelLinkPicker: vi.fn(),
			handleEscapeOverlayOrSelection: vi.fn()
		},
		document: {
			undo: vi.fn(),
			redo: vi.fn(),
			deleteSelectedCaptureGroups: vi.fn()
		},
		input: {
			cancelActiveGesture: vi.fn(() => false)
		}
	};

	return {
		state: base.state,
		rt,
		setModalOpen: (v: boolean) => {
			modalOpen = v;
		},
		setNativeDialogOpen: (v: boolean) => {
			nativeDialogOpen = v;
		},
		setSettingsOpen: (v: boolean) => {
			settingsOpen = v;
		},
		spies: {
			copySelection,
			...rt.camera,
			...rt.draftCapture,
			...rt.selection,
			...rt.document,
			...rt.input,
			closeSettings: base.runtime.host.closeSettings
		}
	};
}

describe('canvas-keyboard-router', () => {
	it('dispatches workspace shortcuts and blocks them when modal or native dialogs are open', () => {
		const { state, rt, setModalOpen, setNativeDialogOpen, spies } = createHarness();

		handleKeyDown(rt, makeKeyEvent('e', { code: 'KeyE' }));
		expect(spies.setMode).toHaveBeenCalledWith('erase');
		expect(state.mode).toBe('erase');

		setNativeDialogOpen(true);
		handleKeyDown(rt, makeKeyEvent('w', { code: 'KeyW' }));
		expect(spies.setMode).toHaveBeenCalledTimes(1);
		expect(state.mode).toBe('erase');

		setNativeDialogOpen(false);
		setModalOpen(true);
		handleKeyDown(rt, makeKeyEvent('w', { code: 'KeyW' }));
		expect(spies.setMode).toHaveBeenCalledTimes(1);
		expect(state.mode).toBe('erase');

		setModalOpen(false);
		handleKeyDown(rt, makeKeyEvent('w', { code: 'KeyW' }));
		expect(spies.setMode).toHaveBeenCalledWith('write');
		expect(state.mode).toBe('write');
	});

	it('routes unified directional arrows, Enter, and Escape for draft capture and move modes', () => {
		const { state, rt, spies } = createHarness();

		state.setDraftCaptureRect({ x: 0, y: 0, width: 100, height: 80 });
		handleKeyDown(rt, makeKeyEvent('ArrowRight'));
		expect(spies.nudgeDraftCapture).toHaveBeenCalledWith(DRAFT_CAPTURE_STEP_PX, 0);

		handleKeyDown(rt, makeKeyEvent('ArrowDown', { shiftKey: true }));
		expect(spies.resizeDraftCapture).toHaveBeenCalledWith(0, DRAFT_CAPTURE_STEP_PX);

		handleKeyDown(rt, makeKeyEvent('Enter'));
		expect(spies.commitDraftCapture).toHaveBeenCalledTimes(1);

		handleKeyDown(rt, makeKeyEvent('Escape'));
		expect(spies.cancelDraftCapture).toHaveBeenCalledTimes(1);

		state.setDraftCaptureRect(null);
		state.setMovingCaptureId('g1');
		handleKeyDown(rt, makeKeyEvent('ArrowLeft'));
		expect(spies.nudgeCapture).toHaveBeenCalledWith('g1', -12, 0);

		handleKeyDown(rt, makeKeyEvent('ArrowRight', { shiftKey: true }));
		expect(spies.nudgeCapture).toHaveBeenCalledWith('g1', 40, 0);

		handleKeyDown(rt, makeKeyEvent('Enter'));
		expect(spies.exitMoveMode).toHaveBeenCalledTimes(1);
	});

	it('preserves Escape cascade priority order across link picker, settings, active gestures, and overlays', () => {
		const { state, rt, setSettingsOpen, spies } = createHarness();

		// 1. Link picker first
		state.setLinkingFromCaptureId('g1');
		setSettingsOpen(true);
		vi.mocked(rt.input.cancelActiveGesture).mockReturnValue(true);

		handleKeyDown(rt, makeKeyEvent('Escape'));
		expect(spies.cancelLinkPicker).toHaveBeenCalledTimes(1);
		expect(spies.closeSettings).not.toHaveBeenCalled();

		// 2. Settings second
		state.setLinkingFromCaptureId(null);
		handleKeyDown(rt, makeKeyEvent('Escape'));
		expect(spies.closeSettings).toHaveBeenCalledTimes(1);
		expect(spies.cancelActiveGesture).not.toHaveBeenCalled();

		// 3. Active pointer gesture third
		handleKeyDown(rt, makeKeyEvent('Escape'));
		expect(spies.cancelActiveGesture).toHaveBeenCalledTimes(1);
		expect(spies.handleEscapeOverlayOrSelection).not.toHaveBeenCalled();

		// 4. Overlay / selection fallback fourth
		vi.mocked(rt.input.cancelActiveGesture).mockReturnValue(false);
		handleKeyDown(rt, makeKeyEvent('Escape'));
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenCalledTimes(1);
	});

	it('resets modifier and active mode flags on keyup and window blur', () => {
		const { state, rt, spies } = createHarness();
		const clearModifierKeysSpy = vi.spyOn(state, 'clearModifierKeys');

		handleKeyDown(rt, makeKeyEvent(' ', { code: 'Space', ctrlKey: true }));
		expect(state.ctrlPressed).toBe(true);
		expect(state.spacePressed).toBe(true);

		handleKeyUp(rt, makeKeyEvent(' ', { code: 'Space', ctrlKey: false }));
		expect(state.ctrlPressed).toBe(false);
		expect(state.spacePressed).toBe(false);

		state.setCtrlPressed(true);
		state.setSpacePressed(true);
		handleWindowBlur(rt);
		expect(clearModifierKeysSpy).toHaveBeenCalledTimes(1);
		expect(state.ctrlPressed).toBe(false);
		expect(state.spacePressed).toBe(false);
		expect(spies.exitMoveMode).toHaveBeenCalledWith(false);
		expect(spies.cancelLinkPicker).toHaveBeenCalledWith(false);
	});

	it('routes arrow keys, Shift+arrow, Enter, and Escape while moving an image', () => {
		const { state, rt, spies } = createHarness();
		state.setMovingImageId('img-1');

		handleKeyDown(rt, makeKeyEvent('ArrowRight'));
		expect(spies.nudgeImage).toHaveBeenLastCalledWith('img-1', 12, 0);

		handleKeyDown(rt, makeKeyEvent('ArrowUp', { shiftKey: true }));
		expect(spies.nudgeImage).toHaveBeenLastCalledWith('img-1', 0, -40);

		handleKeyDown(rt, makeKeyEvent('Enter'));
		expect(spies.exitMoveMode).toHaveBeenCalledTimes(1);

		handleKeyDown(rt, makeKeyEvent('Escape'));
		expect(spies.exitMoveMode).toHaveBeenCalledTimes(2);
	});
});
