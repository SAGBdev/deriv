import { describe, expect, it } from 'vitest';
import { resolveWorkspaceCommand, type KeyboardInput } from './keyboard.ts';

function key(overrides: Partial<KeyboardInput>): KeyboardInput {
	return {
		key: '',
		code: '',
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		altKey: false,
		...overrides
	};
}

describe('resolveWorkspaceCommand', () => {
	it('maps undo and redo shortcuts across Ctrl/Cmd and Shift modifiers', () => {
		expect(resolveWorkspaceCommand(key({ key: 'z', ctrlKey: true }))).toEqual({ type: 'undo' });
		expect(resolveWorkspaceCommand(key({ key: 'z', metaKey: true, shiftKey: true }))).toEqual({
			type: 'redo'
		});
		expect(resolveWorkspaceCommand(key({ key: 'y', ctrlKey: true }))).toEqual({ type: 'redo' });
	});

	it('maps mode switching keys and guards unmodified shortcuts', () => {
		expect(resolveWorkspaceCommand(key({ key: 's' }))).toEqual({ type: 'mode', mode: 'select' });
		expect(resolveWorkspaceCommand(key({ key: 's', ctrlKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: 'l' }))).toEqual({ type: 'mode', mode: 'link' });
		expect(resolveWorkspaceCommand(key({ key: 'f' }))).toEqual({ type: 'fit-all' });
		expect(resolveWorkspaceCommand(key({ key: 'x', altKey: true }))).toBeNull();
	});

	it('maps Space pan hold, copy, delete, reset, and sidebar toggle', () => {
		expect(resolveWorkspaceCommand(key({ key: ' ', code: 'Space' }))).toEqual({
			type: 'pan-hold'
		});
		expect(resolveWorkspaceCommand(key({ key: 'c', ctrlKey: true }))).toEqual({ type: 'copy' });
		expect(resolveWorkspaceCommand(key({ key: 'Delete' }))).toEqual({ type: 'delete-selected' });
		expect(resolveWorkspaceCommand(key({ key: '0' }))).toEqual({ type: 'reset-view' });
		expect(resolveWorkspaceCommand(key({ key: '[' }))).toEqual({ type: 'toggle-sidebar' });
	});
});
