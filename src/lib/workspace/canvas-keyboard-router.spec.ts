import { describe, expect, it, vi } from 'vitest';
import { DRAFT_CAPTURE_STEP_PX } from './canvas-draft-capture.ts';
import { CanvasKeyboardRouter } from './canvas-keyboard-router.ts';
import { CanvasUiState } from './canvas-ui-state.svelte.ts';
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

	const state = new CanvasUiState();

	const copySelection = vi.fn();
	const panBy = vi.fn();
	const zoomIn = vi.fn();
	const zoomOut = vi.fn();
	const resetView = vi.fn();
	const fitAllContent = vi.fn();
	const captureSelectedOrStartDraft = vi.fn();
	const nudgeDraftCapture = vi.fn();
	const resizeDraftCapture = vi.fn();
	const commitDraftCapture = vi.fn();
	const cancelDraftCapture = vi.fn();
	const setMode = vi.fn((mode: WorkspaceMode) => {
		state.setMode(mode);
	});
	const nudgeCapture = vi.fn();
	const exitMoveMode = vi.fn();
	const cancelLinkPicker = vi.fn();
	const cancelActiveGesture = vi.fn(() => false);
	const handleEscapeOverlayOrSelection = vi.fn();
	const closeSettings = vi.fn(() => {
		settingsOpen = false;
	});
	const undo = vi.fn();
	const redo = vi.fn();
	const deleteSelectedCaptureGroups = vi.fn();
	const requestClear = vi.fn();
	const toggleSidebar = vi.fn();

	const router = new CanvasKeyboardRouter({
		doc: { copySelection },
		state,
		viewport: { isEventTargetCanvas: () => false },
		host: {
			isSettingsOpen: () => settingsOpen,
			closeSettings,
			isModalOpen: () => modalOpen,
			areSingleKeyShortcutsEnabled: () => true,
			requestClear,
			toggleSidebar,
			hasOpenNativeDialog: () => nativeDialogOpen,
			hasTextSelection: () => false
		},
		camera: {
			panBy,
			zoomIn,
			zoomOut,
			resetView,
			fitAllContent
		},
		draftCapture: {
			captureSelectedOrStartDraft,
			nudgeDraftCapture,
			resizeDraftCapture,
			commitDraftCapture,
			cancelDraftCapture
		},
		selection: {
			setMode,
			nudgeCapture,
			exitMoveMode,
			cancelLinkPicker,
			handleEscapeOverlayOrSelection
		},
		document: {
			undo,
			redo,
			deleteSelectedCaptureGroups
		},
		input: {
			cancelActiveGesture
		}
	});

	return {
		state,
		router,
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
			panBy,
			zoomIn,
			zoomOut,
			resetView,
			fitAllContent,
			captureSelectedOrStartDraft,
			nudgeDraftCapture,
			resizeDraftCapture,
			commitDraftCapture,
			cancelDraftCapture,
			setMode,
			nudgeCapture,
			exitMoveMode,
			cancelLinkPicker,
			cancelActiveGesture,
			handleEscapeOverlayOrSelection,
			closeSettings,
			undo,
			redo,
			deleteSelectedCaptureGroups,
			requestClear,
			toggleSidebar
		}
	};
}

describe('CanvasKeyboardRouter', () => {
	it('dispatches workspace shortcuts and blocks them when modal or native dialogs are open', () => {
		const { state, router, setModalOpen, setNativeDialogOpen, spies } = createHarness();

		router.handleKeyDown(makeKeyEvent('e', { code: 'KeyE' }));
		expect(spies.setMode).toHaveBeenCalledWith('erase');
		expect(state.mode).toBe('erase');

		setNativeDialogOpen(true);
		router.handleKeyDown(makeKeyEvent('w', { code: 'KeyW' }));
		expect(spies.setMode).toHaveBeenCalledTimes(1);
		expect(state.mode).toBe('erase');

		setNativeDialogOpen(false);
		setModalOpen(true);
		router.handleKeyDown(makeKeyEvent('w', { code: 'KeyW' }));
		expect(spies.setMode).toHaveBeenCalledTimes(1);
		expect(state.mode).toBe('erase');

		setModalOpen(false);
		router.handleKeyDown(makeKeyEvent('w', { code: 'KeyW' }));
		expect(spies.setMode).toHaveBeenCalledWith('write');
		expect(state.mode).toBe('write');
	});

	it('routes unified directional arrows, Enter, and Escape for draft capture and move modes', () => {
		const { state, router, spies } = createHarness();

		state.setDraftCaptureRect({ x: 0, y: 0, width: 100, height: 80 });
		router.handleKeyDown(makeKeyEvent('ArrowRight'));
		expect(spies.nudgeDraftCapture).toHaveBeenCalledWith(DRAFT_CAPTURE_STEP_PX, 0);

		router.handleKeyDown(makeKeyEvent('ArrowDown', { shiftKey: true }));
		expect(spies.resizeDraftCapture).toHaveBeenCalledWith(0, DRAFT_CAPTURE_STEP_PX);

		router.handleKeyDown(makeKeyEvent('Enter'));
		expect(spies.commitDraftCapture).toHaveBeenCalledTimes(1);

		router.handleKeyDown(makeKeyEvent('Escape'));
		expect(spies.cancelDraftCapture).toHaveBeenCalledTimes(1);

		state.setDraftCaptureRect(null);
		state.setMovingCaptureId('g1');
		router.handleKeyDown(makeKeyEvent('ArrowLeft'));
		expect(spies.nudgeCapture).toHaveBeenCalledWith('g1', -12, 0);

		router.handleKeyDown(makeKeyEvent('ArrowRight', { shiftKey: true }));
		expect(spies.nudgeCapture).toHaveBeenCalledWith('g1', 40, 0);

		router.handleKeyDown(makeKeyEvent('Enter'));
		expect(spies.exitMoveMode).toHaveBeenCalledTimes(1);
	});

	it('preserves Escape cascade priority order across link picker, settings, active gestures, and overlays', () => {
		const { state, router, setSettingsOpen, spies } = createHarness();

		// 1. Link picker first
		state.setLinkingFromCaptureId('g1');
		setSettingsOpen(true);
		spies.cancelActiveGesture.mockReturnValue(true);

		router.handleKeyDown(makeKeyEvent('Escape'));
		expect(spies.cancelLinkPicker).toHaveBeenCalledTimes(1);
		expect(spies.closeSettings).not.toHaveBeenCalled();

		// 2. Settings second
		state.setLinkingFromCaptureId(null);
		router.handleKeyDown(makeKeyEvent('Escape'));
		expect(spies.closeSettings).toHaveBeenCalledTimes(1);
		expect(spies.cancelActiveGesture).not.toHaveBeenCalled();

		// 3. Active pointer gesture third
		router.handleKeyDown(makeKeyEvent('Escape'));
		expect(spies.cancelActiveGesture).toHaveBeenCalledTimes(1);
		expect(spies.handleEscapeOverlayOrSelection).not.toHaveBeenCalled();

		// 4. Overlay / selection fallback fourth
		spies.cancelActiveGesture.mockReturnValue(false);
		router.handleKeyDown(makeKeyEvent('Escape'));
		expect(spies.handleEscapeOverlayOrSelection).toHaveBeenCalledTimes(1);
	});

	it('resets modifier and active mode flags on keyup and window blur', () => {
		const { state, router, spies } = createHarness();
		const clearModifierKeysSpy = vi.spyOn(state, 'clearModifierKeys');

		router.handleKeyDown(makeKeyEvent(' ', { code: 'Space', ctrlKey: true }));
		expect(state.ctrlPressed).toBe(true);
		expect(state.spacePressed).toBe(true);

		router.handleKeyUp(makeKeyEvent(' ', { code: 'Space', ctrlKey: false }));
		expect(state.ctrlPressed).toBe(false);
		expect(state.spacePressed).toBe(false);

		state.setCtrlPressed(true);
		state.setSpacePressed(true);
		router.handleWindowBlur();
		expect(clearModifierKeysSpy).toHaveBeenCalledTimes(1);
		expect(state.ctrlPressed).toBe(false);
		expect(state.spacePressed).toBe(false);
		expect(spies.exitMoveMode).toHaveBeenCalledWith(false);
		expect(spies.cancelLinkPicker).toHaveBeenCalledWith(false);
	});
});
