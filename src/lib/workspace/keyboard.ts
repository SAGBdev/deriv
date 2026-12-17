import type { CanvasMode } from '#lib/canvas/types.ts';

export interface KeyboardInput {
	key: string;
	code: string;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
	altKey: boolean;
}

export type WorkspaceCommand =
	| { type: 'pan-hold' }
	| { type: 'undo' }
	| { type: 'redo' }
	| { type: 'copy' }
	| { type: 'mode'; mode: CanvasMode }
	| { type: 'request-clear' }
	| { type: 'delete-selected' }
	| { type: 'fit-all' }
	| { type: 'reset-view' }
	| { type: 'toggle-sidebar' };

export function resolveWorkspaceCommand(e: KeyboardInput): WorkspaceCommand | null {
	const mod = e.metaKey || e.ctrlKey;
	const lower = e.key.toLowerCase();
	const unmodified = !e.ctrlKey && !e.metaKey && !e.altKey;

	if (e.code === 'Space') {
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
	if (unmodified && lower === 's') {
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
	if (unmodified && lower === 'l') {
		return { type: 'mode', mode: 'link' };
	}
	if (unmodified && lower === 'x') {
		return { type: 'request-clear' };
	}
	if (e.key === 'Delete' || e.key === 'Backspace') {
		return { type: 'delete-selected' };
	}
	if (unmodified && lower === 'f') {
		return { type: 'fit-all' };
	}
	if (e.key === '0') {
		return { type: 'reset-view' };
	}
	if (e.key === '[') {
		return { type: 'toggle-sidebar' };
	}
	return null;
}
