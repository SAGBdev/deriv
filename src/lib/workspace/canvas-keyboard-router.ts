import type { Rect } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import { DRAFT_CAPTURE_STEP_PX } from './canvas-draft-capture.ts';
import { browserHasOpenNativeDialog, browserHasTextSelection } from './canvas-viewport-adapter.ts';
import {
	isDraftControlTarget,
	isInteractiveControlTarget,
	isMoveNudgeTarget,
	isTypingTarget,
	resolveWorkspaceCommand
} from './keyboard.ts';
import type { CanvasControllerHost, WorkspaceMode } from './types.ts';

interface DirectionalModeConfig {
	step: number;
	isEnterExemptTarget: (target: EventTarget | null) => boolean;
	onArrow: (dx: number, dy: number, shiftKey: boolean) => void;
	onEscape: () => void;
	onEnter: () => void;
}

export interface CanvasKeyboardStatePort {
	mode: WorkspaceMode;
	readonly effectiveMode: WorkspaceMode;
	spacePressed: boolean;
	ctrlPressed: boolean;
	readonly selectedCaptureIds: string[];
	readonly selectedImageSet: ReadonlySet<string>;
	readonly hasSelection: boolean;
	movingCaptureId: string | null;
	linkingFromCaptureId: string | null;
	readonly draftCaptureRect: Rect | null;
}

export type CanvasKeyboardDocPort = Pick<CanvasDocumentState, 'copySelection'>;

export interface CanvasKeyboardViewportPort {
	isEventTargetCanvas: (target: EventTarget | null) => boolean;
}

export type CanvasKeyboardHostPort = Pick<
	CanvasControllerHost,
	| 'isSettingsOpen'
	| 'closeSettings'
	| 'isModalOpen'
	| 'areSingleKeyShortcutsEnabled'
	| 'requestClear'
	| 'toggleSidebar'
	| 'hasOpenNativeDialog'
	| 'hasTextSelection'
>;

export interface CanvasKeyboardContext {
	doc: CanvasKeyboardDocPort;
	state: CanvasKeyboardStatePort;
	viewport: CanvasKeyboardViewportPort;
	host: CanvasKeyboardHostPort;
	panBy: (dx: number, dy: number) => void;
	zoomIn: () => void;
	zoomOut: () => void;
	resetView: () => void;
	fitAllContent: () => void;
	captureSelectedOrStartDraft: () => void;
	nudgeDraftCapture: (dx: number, dy: number) => void;
	resizeDraftCapture: (dw: number, dh: number) => void;
	commitDraftCapture: () => void;
	cancelDraftCapture: (announceCancel?: boolean) => void;
	nudgeCapture: (id: string, dx: number, dy: number) => void;
	exitMoveMode: (announceExit?: boolean) => void;
	cancelLinkPicker: (announceCancel?: boolean) => void;
	cancelActiveGesture: () => boolean;
	handleEscapeOverlayOrSelection: () => void;
	undo: () => void;
	redo: () => void;
	deleteSelectedCaptureGroups: () => void;
}

function handleDirectionalModeKey(e: KeyboardEvent, config: DirectionalModeConfig): boolean {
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

export class CanvasKeyboardRouter {
	private readonly ctx: CanvasKeyboardContext;

	constructor(ctx: CanvasKeyboardContext) {
		this.ctx = ctx;
	}

	handleKeyDown = (e: KeyboardEvent): void => {
		this.ctx.state.ctrlPressed = e.ctrlKey || e.metaKey;

		if (
			this.ctx.host.isModalOpen() ||
			(this.ctx.host.hasOpenNativeDialog ?? browserHasOpenNativeDialog)()
		) {
			return;
		}

		if (this.ctx.state.draftCaptureRect !== null && !isTypingTarget(e.target)) {
			const handled = handleDirectionalModeKey(e, {
				step: DRAFT_CAPTURE_STEP_PX,
				isEnterExemptTarget: isDraftControlTarget,
				onArrow: (dx, dy, shiftKey) => {
					if (shiftKey) {
						this.ctx.resizeDraftCapture(dx, dy);
					} else {
						this.ctx.nudgeDraftCapture(dx, dy);
					}
				},
				onEscape: () => this.ctx.cancelDraftCapture(),
				onEnter: () => this.ctx.commitDraftCapture()
			});
			if (handled) return;
		}

		const movingCaptureId = this.ctx.state.movingCaptureId;
		if (movingCaptureId !== null && !isTypingTarget(e.target)) {
			const handled = handleDirectionalModeKey(e, {
				step: e.shiftKey ? 40 : 12,
				isEnterExemptTarget: isMoveNudgeTarget,
				onArrow: (dx, dy) => this.ctx.nudgeCapture(movingCaptureId, dx, dy),
				onEscape: () => this.ctx.exitMoveMode(),
				onEnter: () => this.ctx.exitMoveMode()
			});
			if (handled) return;
		}

		if (e.key === 'Escape') {
			e.preventDefault();
			if (this.ctx.state.linkingFromCaptureId !== null) {
				this.ctx.cancelLinkPicker();
				return;
			}
			if (this.ctx.host.isSettingsOpen()) {
				this.ctx.host.closeSettings();
				return;
			}
			if (this.ctx.cancelActiveGesture()) {
				return;
			}
			this.ctx.handleEscapeOverlayOrSelection();
			return;
		}

		if (isTypingTarget(e.target)) return;

		const command = resolveWorkspaceCommand(e, {
			singleKeyShortcuts: this.ctx.host.areSingleKeyShortcutsEnabled?.() ?? true,
			isInteractiveTarget: isInteractiveControlTarget(e.target),
			isCanvasFocused: this.ctx.viewport.isEventTargetCanvas(e.target)
		});
		if (!command) return;

		switch (command.type) {
			case 'pan-hold':
				e.preventDefault();
				this.ctx.state.spacePressed = true;
				break;
			case 'pan':
				e.preventDefault();
				this.ctx.panBy(command.dx, command.dy);
				break;
			case 'canvas-capture':
				if (this.ctx.state.effectiveMode !== 'capture') return;
				e.preventDefault();
				this.ctx.captureSelectedOrStartDraft();
				break;
			case 'undo':
				e.preventDefault();
				this.ctx.undo();
				break;
			case 'redo':
				e.preventDefault();
				this.ctx.redo();
				break;
			case 'copy':
				if ((this.ctx.host.hasTextSelection ?? browserHasTextSelection)()) return;
				if (!this.ctx.state.hasSelection) return;
				e.preventDefault();
				this.ctx.doc.copySelection({
					selectedImageSet: this.ctx.state.selectedImageSet,
					selectedCaptureIds: this.ctx.state.selectedCaptureIds
				});
				break;
			case 'mode':
				if (command.mode !== 'capture' && this.ctx.state.draftCaptureRect !== null) {
					this.ctx.cancelDraftCapture(false);
				}
				this.ctx.state.mode = command.mode;
				break;
			case 'request-clear':
				e.preventDefault();
				this.ctx.host.requestClear();
				break;
			case 'delete-selected':
				if (!this.ctx.state.hasSelection) return;
				e.preventDefault();
				this.ctx.deleteSelectedCaptureGroups();
				break;
			case 'fit-all':
				e.preventDefault();
				this.ctx.fitAllContent();
				break;
			case 'reset-view':
				this.ctx.resetView();
				break;
			case 'zoom-in':
				e.preventDefault();
				this.ctx.zoomIn();
				break;
			case 'zoom-out':
				e.preventDefault();
				this.ctx.zoomOut();
				break;
			case 'toggle-sidebar':
				this.ctx.host.toggleSidebar();
				break;
		}
	};

	handleKeyUp = (e: KeyboardEvent): void => {
		this.ctx.state.ctrlPressed = e.ctrlKey || e.metaKey;
		if (e.code === 'Space') {
			this.ctx.state.spacePressed = false;
		}
	};

	handleWindowBlur = (): void => {
		this.ctx.state.ctrlPressed = false;
		this.ctx.state.spacePressed = false;
		this.ctx.state.movingCaptureId = null;
		this.ctx.state.linkingFromCaptureId = null;
	};
}
