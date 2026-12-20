import type { CanvasMode } from '#lib/canvas/types.ts';

export interface KeyboardInput {
	key: string;
	code: string;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
	altKey: boolean;
}

export interface ResolveWorkspaceCommandOptions {
	singleKeyShortcuts?: boolean;
	isInteractiveTarget?: boolean;
	isCanvasFocused?: boolean;
}

const INTERACTIVE_CONTROL_SELECTOR =
	'button, a[href], summary, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="menuitem"]';
const DRAFT_CONTROL_SELECTOR = '[data-draft-control]';
const MOVE_NUDGE_SELECTOR = '[data-move-nudge]';

function matchesSelector(target: EventTarget | null, selector: string): boolean {
	if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
	return target.closest(selector) !== null;
}

export function isTypingTarget(target: EventTarget | null): boolean {
	if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
	const tag = target.tagName;
	return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target.isContentEditable;
}

export function isInteractiveControlTarget(target: EventTarget | null): boolean {
	return matchesSelector(target, INTERACTIVE_CONTROL_SELECTOR);
}

export function isDraftControlTarget(target: EventTarget | null): boolean {
	return matchesSelector(target, DRAFT_CONTROL_SELECTOR);
}

export function isMoveNudgeTarget(target: EventTarget | null): boolean {
	return matchesSelector(target, MOVE_NUDGE_SELECTOR);
}

export type WorkspaceCommand =
	| { type: 'pan-hold' }
	| { type: 'pan'; dx: number; dy: number }
	| { type: 'canvas-capture' }
	| { type: 'undo' }
	| { type: 'redo' }
	| { type: 'copy' }
	| { type: 'mode'; mode: CanvasMode }
	| { type: 'request-clear' }
	| { type: 'delete-selected' }
	| { type: 'fit-all' }
	| { type: 'reset-view' }
	| { type: 'zoom-in' }
	| { type: 'zoom-out' }
	| { type: 'toggle-sidebar' };

export function resolveWorkspaceCommand(
	e: KeyboardInput,
	options: ResolveWorkspaceCommandOptions = {}
): WorkspaceCommand | null {
	const {
		singleKeyShortcuts = true,
		isInteractiveTarget = false,
		isCanvasFocused = false
	} = options;
	const mod = e.metaKey || e.ctrlKey;
	const lower = e.key.toLowerCase();
	const unmodified = !e.ctrlKey && !e.metaKey && !e.altKey;

	if (e.code === 'Space') {
		if (isInteractiveTarget) return null;
		return { type: 'pan-hold' };
	}
	if (mod && lower === 'z') {
		return { type: e.shiftKey ? 'redo' : 'undo' };
	}
	if (mod && !e.shiftKey && lower === 'y') {
		return { type: 'redo' };
	}
	if (mod && lower === 'c') {
		return { type: 'copy' };
	}
	if (e.key === 'Delete' || e.key === 'Backspace') {
		return { type: 'delete-selected' };
	}
	if (isCanvasFocused && unmodified) {
		const step = e.shiftKey ? 160 : 64;
		if (e.key === 'ArrowUp') return { type: 'pan', dx: 0, dy: -step };
		if (e.key === 'ArrowDown') return { type: 'pan', dx: 0, dy: step };
		if (e.key === 'ArrowLeft') return { type: 'pan', dx: -step, dy: 0 };
		if (e.key === 'ArrowRight') return { type: 'pan', dx: step, dy: 0 };
		if (e.key === 'Enter' && !e.shiftKey) return { type: 'canvas-capture' };
	}

	if (!singleKeyShortcuts || isInteractiveTarget || !unmodified) {
		return null;
	}

	if (lower === 's') {
		return { type: 'mode', mode: 'select' };
	}
	if (lower === 'w') {
		return { type: 'mode', mode: 'write' };
	}
	if (lower === 'e') {
		return { type: 'mode', mode: 'erase' };
	}
	if (lower === 'c') {
		return { type: 'mode', mode: 'capture' };
	}
	if (lower === 'l') {
		return { type: 'mode', mode: 'link' };
	}
	if (lower === 'x') {
		return { type: 'request-clear' };
	}
	if (lower === 'f') {
		return { type: 'fit-all' };
	}
	if (e.key === '0') {
		return { type: 'reset-view' };
	}
	if (e.key === '+' || e.key === '=') {
		return { type: 'zoom-in' };
	}
	if (e.key === '-') {
		return { type: 'zoom-out' };
	}
	if (e.key === '[') {
		return { type: 'toggle-sidebar' };
	}
	return null;
}
