import { describe, expect, it, vi } from 'vitest';
import {
	extractImageFile,
	handleDragLeave,
	handleDragOver,
	handleDrop,
	handlePaste,
	hasImageTransfer,
	type MediaIngestionRuntime
} from './canvas-media-ingestion.ts';
import { createMockWorkspaceRuntime } from './test-helpers.ts';

function createHarness(hasCopiedCaptures = false) {
	const base = createMockWorkspaceRuntime({
		canvasRect: { left: 100, top: 50, width: 800, height: 600 }
	});
	base.state.setCamera({ x: 10, y: 20, zoom: 2 });
	vi.spyOn(base.doc, 'hasCopiedCaptures').mockReturnValue(hasCopiedCaptures);
	const fakeCanvas = { width: 120, height: 80 } as unknown as HTMLCanvasElement;
	const decodeImage = vi.fn(() => Promise.resolve(fakeCanvas));
	const persistImage = vi.fn();
	const persistImages = vi.fn();
	const compressImageInBackground = vi.fn();

	const mediaRuntime: MediaIngestionRuntime = {
		...base.runtime,
		persistence: {
			schedulePersist: base.spies.schedulePersist,
			persistImage,
			persistImages,
			decodeImage,
			compressImageInBackground
		}
	};

	return {
		doc: base.doc,
		state: base.state,
		mediaRuntime,
		spies: { decodeImage, persistImage, persistImages, compressImageInBackground }
	};
}

describe('canvas-media-ingestion', () => {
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

	it('detects image transfers from items or files and ignores non-image transfers or null', () => {
		const imageFile = { type: 'image/png', name: 'math.png' } as unknown as File;
		const textFile = { type: 'text/plain', name: 'note.txt' } as unknown as File;

		expect(
			hasImageTransfer({
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
				files: []
			} as unknown as DataTransfer)
		).toBe(true);

		expect(
			hasImageTransfer({
				items: [],
				files: [imageFile]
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

	it('pastes clipboard image files or falls back to copied captures', async () => {
		const imageFile = { type: 'image/png', name: 'clip.png' } as unknown as File;
		const { doc, mediaRuntime, spies } = createHarness(true);
		const pasteSpy = vi.spyOn(doc, 'pasteCopiedCaptures').mockReturnValue(null);
		vi.spyOn(doc, 'getCopiedCaptureBounds').mockReturnValue({
			x: 0,
			y: 0,
			width: 100,
			height: 60
		});
		const preventDefault = vi.fn();

		handlePaste(mediaRuntime, {
			target: null,
			clipboardData: {
				items: [{ kind: 'file', type: 'image/png', getAsFile: () => imageFile }],
				files: []
			},
			preventDefault
		} as unknown as ClipboardEvent);

		await Promise.resolve();
		expect(preventDefault).toHaveBeenCalledTimes(1);
		expect(spies.decodeImage).toHaveBeenCalledWith(imageFile);
		expect(doc.images).toHaveLength(1);
		expect(pasteSpy).not.toHaveBeenCalled();

		handlePaste(mediaRuntime, {
			target: null,
			clipboardData: { items: [], files: [] },
			preventDefault
		} as unknown as ClipboardEvent);

		expect(pasteSpy).toHaveBeenCalledTimes(1);
	});

	it('tracks drag-over state and projects dropped image coordinates into world space', async () => {
		const imageFile = { type: 'image/webp', name: 'drop.webp' } as unknown as File;
		const { doc, state, mediaRuntime, spies } = createHarness();
		const dragOverEvent = {
			dataTransfer: {
				items: [{ kind: 'file', type: 'image/webp', getAsFile: () => imageFile }],
				files: [],
				dropEffect: 'none'
			},
			preventDefault: vi.fn()
		} as unknown as DragEvent;

		handleDragOver(mediaRuntime, dragOverEvent);
		expect(state.isDragOver).toBe(true);
		expect(dragOverEvent.dataTransfer!.dropEffect).toBe('copy');

		handleDragLeave(mediaRuntime, {
			currentTarget: null,
			relatedTarget: null
		} as unknown as DragEvent);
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

		handleDrop(mediaRuntime, dropEvent);
		await Promise.resolve();
		expect(state.isDragOver).toBe(false);
		expect(dropPreventDefault).toHaveBeenCalledTimes(1);
		expect(spies.decodeImage).toHaveBeenCalledWith(imageFile);
		// sx = 200 - 100 = 100, sy = 150 - 50 = 100; world = (10 + 100/2, 20 + 100/2) = (60, 70)
		expect(doc.images).toHaveLength(1);
		expect(doc.images[0].rect.x).toBe(60 - doc.images[0].rect.width / 2);
		expect(doc.images[0].rect.y).toBe(70 - doc.images[0].rect.height / 2);
	});
});
