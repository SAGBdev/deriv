import type { Stroke } from '#lib/canvas/types.ts';
import type { CanvasImage, CaptureGroup, CaptureLink, HistorySnapshot } from './types.ts';

export const MAX_UNDO_HISTORY = 50;

export function createHistorySnapshot(state: {
	strokes: readonly Stroke[];
	images: readonly CanvasImage[];
	captureGroups: readonly CaptureGroup[];
	links: readonly CaptureLink[];
}): HistorySnapshot {
	return {
		strokes: state.strokes.slice(),
		images: state.images.map((img) => ({ ...img, rect: { ...img.rect } })),
		captureGroups: state.captureGroups.map((g) => ({
			...g,
			rect: { ...g.rect },
			isRecognizing: false,
			ocrProgress: null
		})),
		links: state.links.map((l) => ({ ...l }))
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
	selectedImageIds: readonly string[],
	selectedLinkId: string | null
): {
	selectedCaptureIds: string[];
	selectedImageIds: string[];
	selectedLinkId: string | null;
} {
	const validCaptureIds = new Set(snapshot.captureGroups.map((g) => g.id));
	const validImageIds = new Set(snapshot.images.map((img) => img.id));
	return {
		selectedCaptureIds: selectedCaptureIds.filter((id) => validCaptureIds.has(id)),
		selectedImageIds: selectedImageIds.filter((id) => validImageIds.has(id)),
		selectedLinkId:
			selectedLinkId && snapshot.links.some((l) => l.id === selectedLinkId) ? selectedLinkId : null
	};
}
