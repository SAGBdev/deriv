import { describe, expect, it, vi } from 'vitest';
import {
	CanvasMediaIngestion,
	extractImageFile,
	type CanvasMediaIngestionStatePort
} from './canvas-media-ingestion.ts';

function createHarness(hasCopiedCaptures = false) {
	const state: CanvasMediaIngestionStatePort = {
		camera: { x: 10, y: 20, zoom: 2 },
		isDragOver: false
	};
	const addCanvasImage = vi.fn(() => Promise.resolve());
	const pasteCopiedCaptures = vi.fn();

	const media = new CanvasMediaIngestion({
		doc: { hasCopiedCaptures: () => hasCopiedCaptures },
		state,
		viewport: {
			hasCanvas: () => true,
			getCanvasRect: () => ({ left: 100, top: 50, width: 800, height: 600 })
		},
		addCanvasImage,
		pasteCopiedCaptures
	});

	return { state, media, spies: { addCanvasImage, pasteCopiedCaptures } };
}

describe('CanvasMediaIngestion', () => {
	it('extracts image files from DataTransfer items or files', () => {
		const imageFile = { type: 'image/png', name: 'math.png' } as unknown as File;
		const textFile = { type: 'text/plain', name: 'note.txt' } as unknown as File;

		expect(
			extractImageFile({
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
				files: []
			} as unknown as DataTransfer)
		).toBe(imageFile);

		expect(
			extractImageFile({
				items: [],
				files: [textFile, imageFile]
			} as unknown as DataTransfer)
		).toBe(imageFile);

		expect(extractImageFile(null)).toBeNull();
	});

	it('pastes clipboard image files or falls back to copied captures', () => {
		const imageFile = { type: 'image/png', name: 'clip.png' } as unknown as File;
		const { media, spies } = createHarness(true);
		const preventDefault = vi.fn();

		media.handlePaste({
			target: null,
			clipboardData: {
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
				files: []
			},
			preventDefault
		} as unknown as ClipboardEvent);

		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(spies.addCanvasImage).toHaveBeenCalledWith(imageFile);
		expect(spies.pasteCopiedCaptures).not.toHaveBeenCalled();

		media.handlePaste({
			target: null,
			clipboardData: { items: [], files: [] },
			preventDefault
		} as unknown as ClipboardEvent);

		expect(spies.pasteCopiedCaptures).toHaveBeenCalledTimes(1);
	});

	it('tracks drag-over state and projects dropped image coordinates into world space', () => {
		const imageFile = { type: 'image/webp', name: 'drop.webp' } as unknown as File;
		const { state, media, spies } = createHarness();
		const dragOverEvent = {
			dataTransfer: {
				items: [{ kind: 'file', type: 'image/webp', getAsFile: () => imageFile }],
				files: [],
				dropEffect: 'none'
			},
			preventDefault: vi.fn()
		} as unknown as DragEvent;

		media.handleDragOver(dragOverEvent);
		expect(state.isDragOver).toBe(true);
		expect(dragOverEvent.dataTransfer!.dropEffect).toBe('copy');

		media.handleDragLeave({ currentTarget: null, relatedTarget: null } as unknown as DragEvent);
		expect(state.isDragOver).toBe(false);

		const dropPreventDefault = vi.fn();
		const dropEvent = {
			clientX: 200,
			clientY: 150,
			dataTransfer: {
				items: [{ kind: 'file', type: 'image/webp', getAsFile: () => imageFile }],
				files: []
			},
			preventDefault: dropPreventDefault
		} as unknown as DragEvent;

		media.handleDrop(dropEvent);
		expect(state.isDragOver).toBe(false);
		expect(dropPreventDefault).toHaveBeenCalledTimes(1);
		// sx = 200 - 100 = 100, sy = 150 - 50 = 100; world = (10 + 100/2, 20 + 100/2) = (60, 70)
		expect(spies.addCanvasImage).toHaveBeenCalledWith(imageFile, { x: 60, y: 70 });
	});
});
