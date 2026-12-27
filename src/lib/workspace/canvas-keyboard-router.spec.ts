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
		defaultPrevented: boolean;
		target: EventTarget | null;
		preventDefault: ReturnType<typeof vi.fn>;
	}> = {}
): KeyboardEvent {
	return {
		key,
		code: overrides.code ?? '',
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		altKey: false,
		defaultPrevented: false,
		target: null,
		preventDefault: overrides.preventDefault ?? vi.fn(),
		...overrides
	} as unknown as KeyboardEvent;
}

function createHarness() {
	let modalOpen = false;
	let nativeDialogOpen = false;
	let settingsOpen = false;
	let visibleToast = false;

	const base = createMockWorkspaceRuntime({
		host: {
			isSettingsOpen: () => settingsOpen,
			closeSettings: vi.fn(() => {
				settingsOpen = false;
			}),
			isModalOpen: () => modalOpen,
			hasOpenNativeDialog: () => nativeDialogOpen,
			hasVisibleToast: () => visibleToast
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
			handleEscapeOverlayOrSelection: vi.fn(() => false)
		},
		document: {
			undo: vi.fn(),
			redo: vi.fn(),
			deleteSelectedCaptureGroups: vi.fn()
		},
		input: {
			cancelActiveGesture: vi.fn(() => false),
			hasActiveGesture: vi.fn(() => false)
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
		setVisibleToast: (v: boolean) => {
			visibleToast = v;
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

	it('preserves Escape cascade priority order across settings, active gestures, and overlays', () => {
		const { rt, setSettingsOpen, setVisibleToast, spies } = createHarness();

		setSettingsOpen(true);
		vi.mocked(rt.input.cancelActiveGesture).mockReturnValue(true);

		// 1. Settings first
		const settingsPreventDefault = vi.fn();
		handleKeyDown(rt, makeKeyEvent('Escape', { preventDefault: settingsPreventDefault }));
		expect(settingsPreventDefault).toHaveBeenCalledTimes(1);
		expect(spies.closeSettings).toHaveBeenCalledTimes(1);
		expect(spies.cancelActiveGesture).not.toHaveBeenCalled();

		// 2. Active pointer gesture second
		const gesturePreventDefault = vi.fn();
		handleKeyDown(rt, makeKeyEvent('Escape', { preventDefault: gesturePreventDefault }));
		expect(gesturePreventDefault).toHaveBeenCalledTimes(1);
		expect(spies.cancelActiveGesture).toHaveBeenCalledTimes(1);
		expect(spies.handleEscapeOverlayOrSelection).not.toHaveBeenCalled();

		// 3. Overlay / selection returns true -> preventDefault called
		vi.mocked(rt.input.cancelActiveGesture).mockReturnValue(false);
		vi.mocked(rt.selection.handleEscapeOverlayOrSelection).mockReturnValue(true);
		const overlayPreventDefault = vi.fn();
		handleKeyDown(rt, makeKeyEvent('Escape', { preventDefault: overlayPreventDefault }));
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenCalledWith({ dismissOnly: false });
		expect(overlayPreventDefault).toHaveBeenCalledTimes(1);

		// 4. Idle workspace returns false -> preventDefault NOT called
		vi.mocked(rt.selection.handleEscapeOverlayOrSelection).mockReturnValue(false);
		const idlePreventDefault = vi.fn();
		handleKeyDown(rt, makeKeyEvent('Escape', { preventDefault: idlePreventDefault }));
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenLastCalledWith({ dismissOnly: false });
		expect(idlePreventDefault).not.toHaveBeenCalled();

		// 5. Visible toast passes dismissOnly: true and leaves Escape unhandled when false
		setVisibleToast(true);
		const toastPreventDefault = vi.fn();
		handleKeyDown(rt, makeKeyEvent('Escape', { preventDefault: toastPreventDefault }));
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenLastCalledWith({ dismissOnly: true });
		expect(toastPreventDefault).not.toHaveBeenCalled();

		// 6. Omitted hasVisibleToast defaults to false without global UI state
		const rtWithoutToast = {
			...rt,
			host: { ...rt.host, hasVisibleToast: undefined }
		};
		handleKeyDown(rtWithoutToast, makeKeyEvent('Escape', { preventDefault: vi.fn() }));
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenLastCalledWith({ dismissOnly: false });

		// 7. Already prevented Escape event is ignored
		const preventedEsc = makeKeyEvent('Escape', { defaultPrevented: true });
		const callsBefore = vi.mocked(rt.selection.handleEscapeOverlayOrSelection).mock.calls.length;
		handleKeyDown(rt, preventedEsc);
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenCalledTimes(callsBefore);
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

	it('leaves Enter to native interactive controls and ignores defaultPrevented keys in draft and move modes', () => {
		const { state, rt, spies } = createHarness();

		const originalElement = globalThis.Element;
		class FakeElement {
			constructor(private readonly matchedSelector: string | null) {}
			closest(selector: string) {
				if (!this.matchedSelector) return null;
				return selector
					.split(',')
					.map((s) => s.trim())
					.includes(this.matchedSelector)
					? this
					: null;
			}
		}
		Object.defineProperty(globalThis, 'Element', {
			value: FakeElement,
			configurable: true,
			writable: true
		});

		try {
			const buttonTarget = new FakeElement('button') as unknown as EventTarget;
			const linkTarget = new FakeElement('a[href]') as unknown as EventTarget;
			const canvasTarget = new FakeElement('canvas') as unknown as EventTarget;

			// Draft capture mode
			state.setDraftCaptureRect({ x: 0, y: 0, width: 100, height: 80 });

			const buttonPrevent = vi.fn();
			handleKeyDown(
				rt,
				makeKeyEvent('Enter', { target: buttonTarget, preventDefault: buttonPrevent })
			);
			expect(spies.commitDraftCapture).not.toHaveBeenCalled();
			expect(buttonPrevent).not.toHaveBeenCalled();

			const linkPrevent = vi.fn();
			handleKeyDown(rt, makeKeyEvent('Enter', { target: linkTarget, preventDefault: linkPrevent }));
			expect(spies.commitDraftCapture).not.toHaveBeenCalled();
			expect(linkPrevent).not.toHaveBeenCalled();

			// Prevented arrow key (e.g. roving radio/tab) does not move or resize the draft box
			handleKeyDown(rt, makeKeyEvent('ArrowDown', { defaultPrevented: true }));
			expect(spies.nudgeDraftCapture).not.toHaveBeenCalled();
			expect(spies.resizeDraftCapture).not.toHaveBeenCalled();

			// Enter on canvas or null (document.body) still commits the draft box
			handleKeyDown(rt, makeKeyEvent('Enter', { target: canvasTarget }));
			expect(spies.commitDraftCapture).toHaveBeenCalledTimes(1);

			handleKeyDown(rt, makeKeyEvent('Enter', { target: null }));
			expect(spies.commitDraftCapture).toHaveBeenCalledTimes(2);

			// Move capture mode respects interactive controls and defaultPrevented
			state.setDraftCaptureRect(null);
			state.setMovingCaptureId('g1');

			handleKeyDown(rt, makeKeyEvent('Enter', { target: buttonTarget }));
			handleKeyDown(rt, makeKeyEvent('Enter', { target: linkTarget }));
			expect(spies.exitMoveMode).not.toHaveBeenCalled();

			handleKeyDown(rt, makeKeyEvent('ArrowRight', { defaultPrevented: true }));
			expect(spies.nudgeCapture).not.toHaveBeenCalled();

			handleKeyDown(rt, makeKeyEvent('Enter', { target: canvasTarget }));
			expect(spies.exitMoveMode).toHaveBeenCalledTimes(1);

			// Move image mode respects interactive controls and defaultPrevented
			state.setMovingCaptureId(null);
			state.setMovingImageId('img-1');

			handleKeyDown(rt, makeKeyEvent('Enter', { target: buttonTarget }));
			handleKeyDown(rt, makeKeyEvent('ArrowUp', { defaultPrevented: true }));
			expect(spies.exitMoveMode).toHaveBeenCalledTimes(1);
			expect(spies.nudgeImage).not.toHaveBeenCalled();
		} finally {
			Object.defineProperty(globalThis, 'Element', {
				value: originalElement,
				configurable: true,
				writable: true
			});
		}
	});

	it('ignores undo, redo, and delete-selected while a pointer gesture is active', () => {
		const { state, rt, spies } = createHarness();
		state.selectSingleCapture('g1');
		vi.mocked(rt.input.hasActiveGesture).mockReturnValue(true);

		handleKeyDown(rt, makeKeyEvent('z', { ctrlKey: true }));
		handleKeyDown(rt, makeKeyEvent('y', { ctrlKey: true }));
		handleKeyDown(rt, makeKeyEvent('Delete'));
		expect(spies.undo).not.toHaveBeenCalled();
		expect(spies.redo).not.toHaveBeenCalled();
		expect(spies.deleteSelectedCaptureGroups).not.toHaveBeenCalled();

		vi.mocked(rt.input.hasActiveGesture).mockReturnValue(false);
		handleKeyDown(rt, makeKeyEvent('z', { ctrlKey: true }));
		handleKeyDown(rt, makeKeyEvent('y', { ctrlKey: true }));
		handleKeyDown(rt, makeKeyEvent('Delete'));
		expect(spies.undo).toHaveBeenCalledTimes(1);
		expect(spies.redo).toHaveBeenCalledTimes(1);
		expect(spies.deleteSelectedCaptureGroups).toHaveBeenCalledTimes(1);
	});
});
