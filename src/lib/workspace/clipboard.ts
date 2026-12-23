import { rectsIntersect } from '#lib/canvas/geometry.ts';
import type { Rect, Stroke } from '#lib/canvas/types.ts';
import type { CanvasImage, CaptureGroup, CaptureLink, CopiedCaptureBundle } from './types.ts';

export function collectCapturesForImages(
	selectedImages: readonly CanvasImage[],
	allCaptures: readonly CaptureGroup[]
): CaptureGroup[] {
	if (selectedImages.length === 0) return [];
	const seen = new Set<string>();
	const result: CaptureGroup[] = [];
	for (const img of selectedImages) {
		for (const g of allCaptures) {
			if (!seen.has(g.id) && rectsIntersect(g.rect, img.rect)) {
				seen.add(g.id);
				result.push(g);
			}
		}
	}
	return result;
}

export function collectStrokesForGroups(
	groups: readonly CaptureGroup[],
	allStrokes: readonly Stroke[]
): Stroke[] {
	const seen = new Set<string>();
	const result: Stroke[] = [];
	for (const g of groups) {
		for (const s of allStrokes) {
			if (!seen.has(s.id) && rectsIntersect(s.bounds, g.rect)) {
				seen.add(s.id);
				result.push(s);
			}
		}
	}
	return result;
}

export function buildCopiedCaptureBundle(params: {
	images: readonly CanvasImage[];
	selectedImageIds: ReadonlySet<string>;
	captureGroups: readonly CaptureGroup[];
	selectedCaptureIds: readonly string[];
	strokes: readonly Stroke[];
	links: readonly CaptureLink[];
}): CopiedCaptureBundle | null {
	const selectedImages = params.images.filter((img) => params.selectedImageIds.has(img.id));
	const attachedCaptures = collectCapturesForImages(selectedImages, params.captureGroups);
	const captureIds = new Set<string>(params.selectedCaptureIds);
	for (const g of attachedCaptures) {
		captureIds.add(g.id);
	}
	const selectedCaptures = params.captureGroups.filter((g) => captureIds.has(g.id));
	if (selectedCaptures.length === 0 && selectedImages.length === 0) return null;

	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const img of selectedImages) {
		minX = Math.min(minX, img.rect.x);
		minY = Math.min(minY, img.rect.y);
		maxX = Math.max(maxX, img.rect.x + img.rect.width);
		maxY = Math.max(maxY, img.rect.y + img.rect.height);
	}
	for (const g of selectedCaptures) {
		minX = Math.min(minX, g.rect.x);
		minY = Math.min(minY, g.rect.y);
		maxX = Math.max(maxX, g.rect.x + g.rect.width);
		maxY = Math.max(maxY, g.rect.y + g.rect.height);
	}

	const capturedStrokes = collectStrokesForGroups(selectedCaptures, params.strokes).map((s) => ({
		id: s.id,
		color: s.color,
		baseWidth: s.baseWidth,
		bounds: { ...s.bounds },
		points: s.points.map((p) => ({ ...p }))
	}));

	return {
		bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
		items: selectedCaptures.map((g) => ({
			sourceId: g.id,
			rect: { ...g.rect },
			modelLabel: g.modelLabel,
			modelOverride: g.modelOverride ? { ...g.modelOverride } : null,
			latex: g.latex,
			comment: g.comment,
			ocrNote: g.ocrNote
		})),
		images: selectedImages.map((img) => ({
			sourceId: img.id,
			rect: { ...img.rect },
			canvas: img.canvas,
			persistedBlob: img.persistedBlob
		})),
		strokes: capturedStrokes,
		links: params.links
			.filter((l) => captureIds.has(l.fromId) && captureIds.has(l.toId))
			.map((l) => ({ ...l }))
	};
}

export function materializePastedBundle(
	bundle: CopiedCaptureBundle,
	targetRect: Rect,
	createId: () => string = () => crypto.randomUUID()
): {
	strokes: Stroke[];
	images: CanvasImage[];
	captureGroups: CaptureGroup[];
	links: CaptureLink[];
} {
	const dx = targetRect.x - bundle.bounds.x;
	const dy = targetRect.y - bundle.bounds.y;

	const strokes: Stroke[] = bundle.strokes.map((s) => ({
		id: createId(),
		color: s.color,
		baseWidth: s.baseWidth,
		bounds: {
			x: s.bounds.x + dx,
			y: s.bounds.y + dy,
			width: s.bounds.width,
			height: s.bounds.height
		},
		points: s.points.map((p) => ({
			x: p.x + dx,
			y: p.y + dy,
			pressure: p.pressure
		}))
	}));

	const images: CanvasImage[] = bundle.images.map((item) => ({
		id: createId(),
		rect: {
			x: item.rect.x + dx,
			y: item.rect.y + dy,
			width: item.rect.width,
			height: item.rect.height
		},
		canvas: item.canvas,
		persistedBlob: item.persistedBlob
	}));

	const remappedIds = new Map<string, string>();
	const captureGroups: CaptureGroup[] = bundle.items.map((item) => {
		const id = createId();
		remappedIds.set(item.sourceId, id);
		return {
			id,
			rect: {
				x: item.rect.x + dx,
				y: item.rect.y + dy,
				width: item.rect.width,
				height: item.rect.height
			},
			modelLabel: item.modelLabel,
			modelOverride: item.modelOverride ? { ...item.modelOverride } : null,
			latex: item.latex,
			comment: item.comment,
			ocrNote: item.ocrNote,
			ocrError: null,
			ocrProgress: null,
			isRecognizing: false,
			open: false,
			zoomed: false,
			copied: false
		};
	});

	const links: CaptureLink[] = [];
	for (const link of bundle.links) {
		const nextFrom = remappedIds.get(link.fromId);
		const nextTo = remappedIds.get(link.toId);
		if (nextFrom && nextTo) {
			links.push({
				id: createId(),
				fromId: nextFrom,
				toId: nextTo,
				label: link.label
			});
		}
	}

	return { strokes, images, captureGroups, links };
}
