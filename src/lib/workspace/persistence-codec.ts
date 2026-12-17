import type {
	PersistedCanvasImage,
	PersistedCaptureGroup,
	PersistedCaptureLink
} from '#lib/canvas/storage.ts';
import type { CanvasImage, CaptureGroup, CaptureLink } from './types.ts';

export function hydratePersistedCapture(item: PersistedCaptureGroup): CaptureGroup {
	return {
		id: item.id,
		rect: { ...item.rect },
		modelLabel: item.modelLabel,
		modelOverride: item.modelOverride ? { ...item.modelOverride } : null,
		latex: item.latex,
		comment: item.comment ?? '',
		ocrNote: item.ocrNote,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
}

export function serializeCaptures(groups: readonly CaptureGroup[]): PersistedCaptureGroup[] {
	return groups.map((g) => ({
		id: g.id,
		rect: { ...g.rect },
		modelLabel: g.modelLabel,
		modelOverride: g.modelOverride ? { ...g.modelOverride } : null,
		latex: g.latex,
		comment: g.comment,
		ocrNote: g.ocrNote
	}));
}

export function serializeLinks(links: readonly CaptureLink[]): PersistedCaptureLink[] {
	return links.map((l) => ({
		id: l.id,
		fromId: l.fromId,
		toId: l.toId,
		label: l.label
	}));
}

export function serializeImages(images: readonly CanvasImage[]): PersistedCanvasImage[] {
	const persisted: PersistedCanvasImage[] = [];
	for (const img of images) {
		if (!img.persistedBlob) continue;
		persisted.push({
			id: img.id,
			rect: { ...img.rect },
			blob: img.persistedBlob
		});
	}
	return persisted;
}
