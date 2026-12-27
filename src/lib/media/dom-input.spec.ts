import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	createMediaIngestionHandlers,
	extractImageFile,
	hasImageTransfer,
	isTypingTarget
} from './dom-input.ts';

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('isTypingTarget', () => {
	it('returns true for input, textarea, select, and contenteditable elements', () => {
		class MockHTMLElement {
			tagName: string;
			isContentEditable: boolean;
			constructor(tagName: string, isContentEditable = false) {
				this.tagName = tagName;
				this.isContentEditable = isContentEditable;
			}
		}
		vi.stubGlobal('HTMLElement', MockHTMLElement);

		expect(isTypingTarget(new MockHTMLElement('INPUT') as unknown as EventTarget)).toBe(true);
		expect(isTypingTarget(new MockHTMLElement('TEXTAREA') as unknown as EventTarget)).toBe(true);
		expect(isTypingTarget(new MockHTMLElement('SELECT') as unknown as EventTarget)).toBe(true);
		expect(isTypingTarget(new MockHTMLElement('DIV', true) as unknown as EventTarget)).toBe(true);
		expect(isTypingTarget(new MockHTMLElement('DIV', false) as unknown as EventTarget)).toBe(false);
		expect(isTypingTarget(null)).toBe(false);
	});

	it('returns false when HTMLElement is unavailable', () => {
		vi.stubGlobal('HTMLElement', undefined);
		expect(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(false);
	});
});

describe('transfer helpers', () => {
	const imageFile = { type: 'image/png', name: 'eq.png' } as unknown as File;
	const textFile = { type: 'text/plain', name: 'note.txt' } as unknown as File;

	it('detects image transfers from items or files', () => {
		expect(
			hasImageTransfer({
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
				files: []
			} as unknown as DataTransfer)
		).toBe(true);
		expect(
			hasImageTransfer({
				items: [],
				files: [textFile, imageFile]
			} as unknown as DataTransfer)
		).toBe(true);
		expect(
			hasImageTransfer({
				items: [{ kind: 'file', type: 'text/plain', getAsFile: () => textFile }],
				files: [textFile]
			} as unknown as DataTransfer)
		).toBe(false);
		expect(hasImageTransfer(null)).toBe(false);
	});

	it('extracts the first image file from items or falls back to files', () => {
		expect(
			extractImageFile({
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
				files: []
			} as unknown as DataTransfer)
		).toBe(imageFile);
		expect(
			extractImageFile({
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => null }],
				files: [textFile, imageFile]
			} as unknown as DataTransfer)
		).toBe(imageFile);
		expect(extractImageFile(null)).toBeNull();
	});
});

describe('createMediaIngestionHandlers', () => {
	const imageFile = { type: 'image/png', name: 'math.png' } as unknown as File;
	const imageTransfer = {
		items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
		files: [],
		dropEffect: 'none'
	} as unknown as DataTransfer;

	it('guards paste events inside typing targets and delegates unhandled pastes', () => {
		class MockHTMLElement {
			tagName: string;
			isContentEditable = false;
			constructor(tagName: string) {
				this.tagName = tagName;
			}
		}
		vi.stubGlobal('HTMLElement', MockHTMLElement);

		const onImage = vi.fn();
		const onUnhandledPaste = vi.fn();
		const handlers = createMediaIngestionHandlers({ onImage, onUnhandledPaste });

		const typingPreventDefault = vi.fn();
		const typingPaste = {
			target: new MockHTMLElement('INPUT'),
			clipboardData: imageTransfer,
			preventDefault: typingPreventDefault
		} as unknown as ClipboardEvent;
		handlers.handlePaste(typingPaste);
		expect(typingPreventDefault).not.toHaveBeenCalled();
		expect(onImage).not.toHaveBeenCalled();
		expect(onUnhandledPaste).not.toHaveBeenCalled();

		const imagePreventDefault = vi.fn();
		const imagePaste = {
			target: new MockHTMLElement('DIV'),
			clipboardData: imageTransfer,
			preventDefault: imagePreventDefault
		} as unknown as ClipboardEvent;
		handlers.handlePaste(imagePaste);
		expect(imagePreventDefault).toHaveBeenCalledOnce();
		expect(onImage).toHaveBeenCalledWith(imageFile, imagePaste);

		const emptyPaste = {
			target: null,
			clipboardData: { items: [], files: [] },
			preventDefault: vi.fn()
		} as unknown as ClipboardEvent;
		handlers.handlePaste(emptyPaste);
		expect(onUnhandledPaste).toHaveBeenCalledWith(emptyPaste);
	});

	it('tracks nested drag depth and sets copy dropEffect before resetting on drop', () => {
		const onImage = vi.fn();
		const dragStates: boolean[] = [];
		const handlers = createMediaIngestionHandlers({
			trackDragDepth: true,
			preventDefaultOnEmptyDrop: true,
			onImage,
			onDragStateChange: (active) => dragStates.push(active)
		});

		const dragEnter1 = {
			dataTransfer: imageTransfer,
			preventDefault: vi.fn()
		} as unknown as DragEvent;
		const dragEnter2 = {
			dataTransfer: imageTransfer,
			preventDefault: vi.fn()
		} as unknown as DragEvent;
		const dragOverPreventDefault = vi.fn();
		const dragOver = {
			dataTransfer: { ...imageTransfer, dropEffect: 'none' },
			preventDefault: dragOverPreventDefault
		} as unknown as DragEvent;
		const dragLeave = {
			currentTarget: null,
			relatedTarget: null
		} as unknown as DragEvent;

		handlers.handleDragEnter(dragEnter1);
		handlers.handleDragEnter(dragEnter2);
		handlers.handleDragOver(dragOver);
		expect(dragOver.dataTransfer!.dropEffect).toBe('copy');
		expect(dragOverPreventDefault).toHaveBeenCalledOnce();

		// First leave keeps drag active because depth drops from 2 -> 1
		handlers.handleDragLeave(dragLeave);
		expect(dragStates.at(-1)).toBe(true);

		// Second leave drops depth to 0
		handlers.handleDragLeave(dragLeave);
		expect(dragStates.at(-1)).toBe(false);

		// Drop resets drag state and calls onImage
		handlers.handleDragEnter(dragEnter1);
		const dropPreventDefault = vi.fn();
		const drop = {
			dataTransfer: imageTransfer,
			preventDefault: dropPreventDefault
		} as unknown as DragEvent;
		handlers.handleDrop(drop);
		expect(dropPreventDefault).toHaveBeenCalledOnce();
		expect(dragStates.at(-1)).toBe(false);
		expect(onImage).toHaveBeenCalledWith(imageFile, drop);

		// Empty drop still prevents default when configured
		const emptyDropPreventDefault = vi.fn();
		const emptyDrop = {
			dataTransfer: { items: [], files: [] },
			preventDefault: emptyDropPreventDefault
		} as unknown as DragEvent;
		handlers.handleDrop(emptyDrop);
		expect(emptyDropPreventDefault).toHaveBeenCalledOnce();
	});
});
