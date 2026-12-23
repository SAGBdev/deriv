import type { Stroke } from '#lib/canvas/types.ts';
import type {
	PersistedCanvasImage,
	PersistedCaptureGroup,
	PersistedCaptureLink
} from './storage-schema.ts';
import type { CanvasImage, CaptureGroup } from './types.ts';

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
		isRecognizing: false
	};
}

export function serializeCaptureRecord(group: PersistedCaptureGroup): PersistedCaptureGroup {
	return {
		id: group.id,
		rect: {
			x: group.rect.x,
			y: group.rect.y,
			width: group.rect.width,
			height: group.rect.height
		},
		modelLabel: group.modelLabel,
		modelOverride: group.modelOverride ? { ...group.modelOverride } : null,
		latex: group.latex,
		comment: group.comment ?? '',
		ocrNote: group.ocrNote
	};
}

export function serializeCaptures(
	groups: readonly PersistedCaptureGroup[]
): PersistedCaptureGroup[] {
	return groups.map(serializeCaptureRecord);
}

export function serializeLinkRecord(link: PersistedCaptureLink): PersistedCaptureLink {
	return {
		id: link.id,
		fromId: link.fromId,
		toId: link.toId,
		label: link.label
	};
}

export function serializeLinks(links: readonly PersistedCaptureLink[]): PersistedCaptureLink[] {
	return links.map(serializeLinkRecord);
}

export function serializeImages(
	images: readonly CanvasImage[],
	getImageBlob: (id: string) => Blob | undefined
): PersistedCanvasImage[] {
	const persisted: PersistedCanvasImage[] = [];
	for (const img of images) {
		const blob = getImageBlob(img.id);
		if (!blob) continue;
		persisted.push({
			id: img.id,
			rect: { ...img.rect },
			blob
		});
	}
	return persisted;
}

export function serializeStrokeRecord(s: Stroke): Stroke {
	return {
		id: s.id,
		color: s.color,
		baseWidth: s.baseWidth,
		bounds: {
			x: s.bounds.x,
			y: s.bounds.y,
			width: s.bounds.width,
			height: s.bounds.height
		},
		points: s.points.map((p) => ({ x: p.x, y: p.y, pressure: p.pressure }))
	};
}

export function serializeImageRecord(img: PersistedCanvasImage): PersistedCanvasImage {
	return {
		id: img.id,
		rect: {
			x: img.rect.x,
			y: img.rect.y,
			width: img.rect.width,
			height: img.rect.height
		},
		blob: img.blob
	};
}
