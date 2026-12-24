import type { Stroke } from '#lib/canvas/types.ts';
import type { CanvasImage, CaptureGroup, HistorySnapshot } from './types.ts';

export const MAX_UNDO_HISTORY = 50;

export function createHistorySnapshot(state: {
	strokes: readonly Stroke[];
	images: readonly CanvasImage[];
	captureGroups: readonly CaptureGroup[];
}): HistorySnapshot {
	return {
		strokes: state.strokes.slice(),
		images: state.images.map((img) => ({ ...img, rect: { ...img.rect } })),
		captureGroups: state.captureGroups.map((g) => ({
			...g,
			rect: { ...g.rect },
			isRecognizing: false,
			ocrProgress: null
		}))
	};
}

export function pushBoundedSnapshot(
	stack: HistorySnapshot[],
	snapshot: HistorySnapshot,
	limit = MAX_UNDO_HISTORY
): void {
	stack.push(snapshot);
	if (stack.length > limit) {
		stack.shift();
	}
}

export function pruneSelectionToSnapshot(
	snapshot: HistorySnapshot,
	selectedCaptureIds: readonly string[],
	selectedImageIds: readonly string[]
): {
	selectedCaptureIds: string[];
	selectedImageIds: string[];
} {
	const validCaptureIds = new Set(snapshot.captureGroups.map((g) => g.id));
	const validImageIds = new Set(snapshot.images.map((img) => img.id));
	return {
		selectedCaptureIds: selectedCaptureIds.filter((id) => validCaptureIds.has(id)),
		selectedImageIds: selectedImageIds.filter((id) => validImageIds.has(id))
	};
}
