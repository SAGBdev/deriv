import { describe, expect, it } from 'vitest';
import {
	isDraftControlTarget,
	isMoveNudgeTarget,
	resolveWorkspaceCommand,
	type KeyboardInput
} from './keyboard.ts';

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

	it('exempts interactive controls from Space and unmodified single-character commands', () => {
		expect(
			resolveWorkspaceCommand(key({ key: ' ', code: 'Space' }), { isInteractiveTarget: true })
		).toBeNull();
		for (const ch of ['s', 'w', 'e', 'c', 'l', 'x', 'f', '0', '[', '+', '=', '-']) {
			expect(resolveWorkspaceCommand(key({ key: ch }), { isInteractiveTarget: true })).toBeNull();
		}
		expect(
			resolveWorkspaceCommand(key({ key: 'z', ctrlKey: true }), { isInteractiveTarget: true })
		).toEqual({ type: 'undo' });
	});

	it('disables single-character shortcuts when singleKeyShortcuts is false while keeping modifiers and pan-hold', () => {
		for (const ch of ['s', 'w', 'e', 'c', 'l', 'x', 'f', '0', '[', '+', '=', '-']) {
			expect(resolveWorkspaceCommand(key({ key: ch }), { singleKeyShortcuts: false })).toBeNull();
		}
		expect(
			resolveWorkspaceCommand(key({ key: ' ', code: 'Space' }), { singleKeyShortcuts: false })
		).toEqual({ type: 'pan-hold' });
		expect(
			resolveWorkspaceCommand(key({ key: 'z', ctrlKey: true }), { singleKeyShortcuts: false })
		).toEqual({ type: 'undo' });
		expect(
			resolveWorkspaceCommand(key({ key: 'y', ctrlKey: true }), { singleKeyShortcuts: false })
		).toEqual({ type: 'redo' });
		expect(
			resolveWorkspaceCommand(key({ key: 'c', metaKey: true }), { singleKeyShortcuts: false })
		).toEqual({ type: 'copy' });
		expect(resolveWorkspaceCommand(key({ key: 'Delete' }), { singleKeyShortcuts: false })).toEqual({
			type: 'delete-selected'
		});
		expect(
			resolveWorkspaceCommand(key({ key: 'Backspace' }), { singleKeyShortcuts: false })
		).toEqual({ type: 'delete-selected' });
	});

	it('maps +, =, and - to zoom commands without intercepting Ctrl/Meta browser zoom shortcuts', () => {
		expect(resolveWorkspaceCommand(key({ key: '+', shiftKey: true }))).toEqual({ type: 'zoom-in' });
		expect(resolveWorkspaceCommand(key({ key: '=' }))).toEqual({ type: 'zoom-in' });
		expect(resolveWorkspaceCommand(key({ key: '-' }))).toEqual({ type: 'zoom-out' });

		// Browser zoom shortcuts must pass through untouched
		expect(resolveWorkspaceCommand(key({ key: '+', ctrlKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: '=', ctrlKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: '-', ctrlKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: '0', ctrlKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: '+', metaKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: '-', metaKey: true }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: '0', metaKey: true }))).toBeNull();
	});

	it('maps Arrow keys and Enter to canvas commands only when canvas is focused', () => {
		expect(resolveWorkspaceCommand(key({ key: 'ArrowRight' }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: 'Enter' }))).toBeNull();
		expect(resolveWorkspaceCommand(key({ key: 'Enter' }), { isCanvasFocused: true })).toEqual({
			type: 'canvas-capture'
		});
		expect(
			resolveWorkspaceCommand(key({ key: 'Enter' }), {
				isCanvasFocused: true,
				singleKeyShortcuts: false
			})
		).toEqual({ type: 'canvas-capture' });
		expect(resolveWorkspaceCommand(key({ key: 'ArrowRight' }), { isCanvasFocused: true })).toEqual({
			type: 'pan',
			dx: 64,
			dy: 0
		});
		expect(
			resolveWorkspaceCommand(key({ key: 'ArrowLeft', shiftKey: true }), { isCanvasFocused: true })
		).toEqual({ type: 'pan', dx: -160, dy: 0 });
		expect(
			resolveWorkspaceCommand(key({ key: 'ArrowUp' }), {
				isCanvasFocused: true,
				singleKeyShortcuts: false
			})
		).toEqual({ type: 'pan', dx: 0, dy: -64 });
		expect(resolveWorkspaceCommand(key({ key: 'ArrowDown' }), { isCanvasFocused: true })).toEqual({
			type: 'pan',
			dx: 0,
			dy: 64
		});
	});
});

describe('DOM control target helpers', () => {
	it('returns false for null or non-Element targets and matches closest selectors when Element exists', () => {
		expect(isDraftControlTarget(null)).toBe(false);
		expect(isMoveNudgeTarget(null)).toBe(false);

		const originalElement = globalThis.Element;
		class FakeElement {
			constructor(private readonly matchedSelector: string | null) {}
			closest(selector: string) {
				return selector === this.matchedSelector ? this : null;
			}
		}
		Object.defineProperty(globalThis, 'Element', {
			value: FakeElement,
			configurable: true,
			writable: true
		});
		try {
			const draftEl = new FakeElement('[data-draft-control]') as unknown as EventTarget;
			const moveEl = new FakeElement('[data-move-nudge]') as unknown as EventTarget;
			const otherEl = new FakeElement(null) as unknown as EventTarget;

			expect(isDraftControlTarget(draftEl)).toBe(true);
			expect(isDraftControlTarget(moveEl)).toBe(false);
			expect(isDraftControlTarget(otherEl)).toBe(false);

			expect(isMoveNudgeTarget(moveEl)).toBe(true);
			expect(isMoveNudgeTarget(draftEl)).toBe(false);
			expect(isMoveNudgeTarget(otherEl)).toBe(false);
		} finally {
			Object.defineProperty(globalThis, 'Element', {
				value: originalElement,
				configurable: true,
				writable: true
			});
		}
	});
});
