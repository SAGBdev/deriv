import { toastStore } from '#lib/ui/toast.svelte.ts';
import { browserHasOpenNativeDialog, browserHasTextSelection } from './browser-env.ts';
import { DRAFT_CAPTURE_STEP_PX } from './canvas-draft-capture.ts';
import { isInteractiveControlTarget, isTypingTarget, resolveWorkspaceCommand } from './keyboard.ts';
import type { WorkspaceMode } from './types.ts';
import type { WorkspaceRuntime } from './workspace-runtime.ts';

interface DirectionalModeConfig {
	step: number;
	isEnterExemptTarget: (target: EventTarget | null) => boolean;
	onArrow: (dx: number, dy: number, shiftKey: boolean) => void;
	onEscape: () => void;
	onEnter: () => void;
}

export interface KeyboardRouterRuntime extends Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'host'
> {
	camera: {
		panBy: (dx: number, dy: number) => void;
		zoomIn: () => void;
		zoomOut: () => void;
		resetView: () => void;
		fitAllContent: () => void;
	};
	draftCapture: {
		captureSelectedOrStartDraft: () => void;
		nudgeDraftCapture: (dx: number, dy: number) => void;
		resizeDraftCapture: (dw: number, dh: number) => void;
		commitDraftCapture: () => void;
		cancelDraftCapture: (announceCancel?: boolean) => void;
	};
	selection: {
		setMode: (mode: WorkspaceMode) => void;
		nudgeCapture: (id: string, dx: number, dy: number) => void;
		nudgeImage: (id: string, dx: number, dy: number) => void;
		exitMoveMode: (announceExit?: boolean) => void;
		handleEscapeOverlayOrSelection: (options?: { dismissOnly?: boolean }) => boolean;
	};
	document: {
		undo: () => void;
		redo: () => void;
		deleteSelectedCaptureGroups: () => void;
	};
	input: {
		cancelActiveGesture: () => boolean;
		hasActiveGesture: () => boolean;
	};
}

function handleDirectionalModeKey(e: KeyboardEvent, config: DirectionalModeConfig): boolean {
	if (e.defaultPrevented) return false;
	const { step } = config;
	if (e.key === 'ArrowUp') {
		e.preventDefault();
		config.onArrow(0, -step, e.shiftKey);
		return true;
	}
	if (e.key === 'ArrowDown') {
		e.preventDefault();
		config.onArrow(0, step, e.shiftKey);
		return true;
	}
	if (e.key === 'ArrowLeft') {
		e.preventDefault();
		config.onArrow(-step, 0, e.shiftKey);
		return true;
	}
	if (e.key === 'ArrowRight') {
		e.preventDefault();
		config.onArrow(step, 0, e.shiftKey);
		return true;
	}
	if (e.key === 'Escape') {
		e.preventDefault();
		config.onEscape();
		return true;
	}
	if (e.key === 'Enter' && !config.isEnterExemptTarget(e.target)) {
		e.preventDefault();
		config.onEnter();
		return true;
	}
	return false;
}

export function handleKeyDown(rt: KeyboardRouterRuntime, e: KeyboardEvent): void {
	rt.state.setCtrlPressed(e.ctrlKey || e.metaKey);

	if (rt.host.isModalOpen() || (rt.host.hasOpenNativeDialog ?? browserHasOpenNativeDialog)()) {
		return;
	}

	if (rt.state.draftCaptureRect !== null && !isTypingTarget(e.target)) {
		if (e.defaultPrevented) return;
		const handled = handleDirectionalModeKey(e, {
			step: DRAFT_CAPTURE_STEP_PX,
			isEnterExemptTarget: isInteractiveControlTarget,
			onArrow: (dx, dy, shiftKey) => {
				if (shiftKey) {
					rt.draftCapture.resizeDraftCapture(dx, dy);
				} else {
					rt.draftCapture.nudgeDraftCapture(dx, dy);
				}
			},
			onEscape: () => rt.draftCapture.cancelDraftCapture(),
			onEnter: () => rt.draftCapture.commitDraftCapture()
		});
		if (handled) return;
	}

	const movingCaptureId = rt.state.movingCaptureId;
	if (movingCaptureId !== null && !isTypingTarget(e.target)) {
		if (e.defaultPrevented) return;
		const handled = handleDirectionalModeKey(e, {
			step: e.shiftKey ? 40 : 12,
			isEnterExemptTarget: isInteractiveControlTarget,
			onArrow: (dx, dy) => rt.selection.nudgeCapture(movingCaptureId, dx, dy),
			onEscape: () => rt.selection.exitMoveMode(),
			onEnter: () => rt.selection.exitMoveMode()
		});
		if (handled) return;
	}

	const movingImageId = rt.state.movingImageId;
	if (movingImageId !== null && !isTypingTarget(e.target)) {
		if (e.defaultPrevented) return;
		const handled = handleDirectionalModeKey(e, {
			step: e.shiftKey ? 40 : 12,
			isEnterExemptTarget: isInteractiveControlTarget,
			onArrow: (dx, dy) => rt.selection.nudgeImage(movingImageId, dx, dy),
			onEscape: () => rt.selection.exitMoveMode(),
			onEnter: () => rt.selection.exitMoveMode()
		});
		if (handled) return;
	}

	if (e.key === 'Escape') {
		if (e.defaultPrevented) return;
		if (rt.host.isSettingsOpen()) {
			e.preventDefault();
			rt.host.closeSettings();
			return;
		}
		if (rt.input.cancelActiveGesture()) {
			e.preventDefault();
			return;
		}
		const hasVisibleToast = (rt.host.hasVisibleToast ?? (() => toastStore.message !== null))();
		if (rt.selection.handleEscapeOverlayOrSelection({ dismissOnly: hasVisibleToast })) {
			e.preventDefault();
		}
		return;
	}

	if (isTypingTarget(e.target)) return;

	const command = resolveWorkspaceCommand(e, {
		singleKeyShortcuts: rt.host.areSingleKeyShortcutsEnabled?.() ?? true,
		isInteractiveTarget: isInteractiveControlTarget(e.target),
		isCanvasFocused: rt.viewport.isEventTargetCanvas(e.target)
	});
	if (!command) return;

	switch (command.type) {
		case 'pan-hold':
			e.preventDefault();
			rt.state.setSpacePressed(true);
			break;
		case 'pan':
			e.preventDefault();
			rt.camera.panBy(command.dx, command.dy);
			break;
		case 'canvas-capture':
			if (rt.state.effectiveMode !== 'capture') return;
			e.preventDefault();
			rt.draftCapture.captureSelectedOrStartDraft();
			break;
		case 'undo':
			if (rt.input.hasActiveGesture()) return;
			e.preventDefault();
			rt.document.undo();
			break;
		case 'redo':
			if (rt.input.hasActiveGesture()) return;
			e.preventDefault();
			rt.document.redo();
			break;
		case 'copy':
			if ((rt.host.hasTextSelection ?? browserHasTextSelection)()) return;
			if (!rt.state.hasSelection) return;
			e.preventDefault();
			rt.doc.copySelection({
				selectedImageSet: rt.state.selectedImageSet,
				selectedCaptureIds: rt.state.selectedCaptureIds
			});
			break;
		case 'mode':
			rt.selection.setMode(command.mode);
			break;
		case 'request-clear':
			e.preventDefault();
			rt.host.requestClear();
			break;
		case 'delete-selected':
			if (rt.input.hasActiveGesture()) return;
			if (!rt.state.hasSelection) return;
			e.preventDefault();
			rt.document.deleteSelectedCaptureGroups();
			break;
		case 'fit-all':
			e.preventDefault();
			rt.camera.fitAllContent();
			break;
		case 'reset-view':
			rt.camera.resetView();
			break;
		case 'zoom-in':
			e.preventDefault();
			rt.camera.zoomIn();
			break;
		case 'zoom-out':
			e.preventDefault();
			rt.camera.zoomOut();
			break;
		case 'toggle-sidebar':
			rt.host.toggleSidebar();
			break;
	}
}

export function handleKeyUp(rt: KeyboardRouterRuntime, e: KeyboardEvent): void {
	rt.state.setCtrlPressed(e.ctrlKey || e.metaKey);
	if (e.code === 'Space') {
		rt.state.setSpacePressed(false);
	}
}

export function handleWindowBlur(rt: KeyboardRouterRuntime): void {
	rt.state.clearModifierKeys();
	rt.input.cancelActiveGesture();
	rt.selection.exitMoveMode(false);
}
