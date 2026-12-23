import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import { parseModelSelectionObject } from '#lib/ocr/selection.ts';
import type {
	PersistedCanvasImage,
	PersistedCanvasState,
	PersistedCaptureGroup,
	PersistedCaptureLink
} from './storage-schema.ts';

export function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

function isValidRect(value: unknown): value is Rect {
	if (typeof value !== 'object' || value === null) return false;
	const rect = value as Record<string, unknown>;
	return (
		isFiniteNumber(rect.x) &&
		isFiniteNumber(rect.y) &&
		isFiniteNumber(rect.width) &&
		isFiniteNumber(rect.height)
	);
}

function isValidCamera(value: unknown): value is Camera {
	if (typeof value !== 'object' || value === null) return false;
	const camera = value as Record<string, unknown>;
	return (
		isFiniteNumber(camera.x) &&
		isFiniteNumber(camera.y) &&
		isFiniteNumber(camera.zoom) &&
		camera.zoom > 0
	);
}

export function isValidStroke(value: unknown): value is Stroke {
	if (typeof value !== 'object' || value === null) return false;
	const stroke = value as Record<string, unknown>;
	if (
		typeof stroke.id !== 'string' ||
		typeof stroke.color !== 'string' ||
		!isFiniteNumber(stroke.baseWidth) ||
		!isValidRect(stroke.bounds) ||
		!Array.isArray(stroke.points)
	) {
		return false;
	}
	return stroke.points.every((point) => {
		if (typeof point !== 'object' || point === null) return false;
		const p = point as Record<string, unknown>;
		return isFiniteNumber(p.x) && isFiniteNumber(p.y) && isFiniteNumber(p.pressure);
	});
}

export function parsePersistedImage(value: unknown): PersistedCanvasImage | null {
	if (typeof value !== 'object' || value === null) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		!isValidRect(item.rect) ||
		typeof Blob === 'undefined' ||
		!(item.blob instanceof Blob)
	) {
		return null;
	}
	return {
		id: item.id,
		rect: {
			x: item.rect.x,
			y: item.rect.y,
			width: item.rect.width,
			height: item.rect.height
		},
		blob: item.blob
	};
}

function parsePersistedLink(value: unknown): PersistedCaptureLink | null {
	if (typeof value !== 'object' || value === null) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		typeof item.fromId !== 'string' ||
		typeof item.toId !== 'string' ||
		item.fromId === item.toId
	) {
		return null;
	}
	return {
		id: item.id,
		fromId: item.fromId,
		toId: item.toId,
		label: typeof item.label === 'string' ? item.label : ''
	};
}

function parsePersistedCapture(
	value: unknown
): { capture: PersistedCaptureGroup; legacyImage?: PersistedCanvasImage } | null {
	if (typeof value !== 'object' || value === null) return null;
	const item = value as Record<string, unknown>;
	if (
		typeof item.id !== 'string' ||
		!isValidRect(item.rect) ||
		typeof item.modelLabel !== 'string' ||
		typeof item.latex !== 'string'
	) {
		return null;
	}
	const ocrNote = typeof item.ocrNote === 'string' ? item.ocrNote : null;
	const comment = typeof item.comment === 'string' ? item.comment : '';
	const modelOverride = parseModelSelectionObject(item.modelOverride);
	const rect: Rect = {
		x: item.rect.x,
		y: item.rect.y,
		width: item.rect.width,
		height: item.rect.height
	};
	const legacyImage =
		typeof Blob !== 'undefined' && item.screenshotBlob instanceof Blob
			? { id: `${item.id}:image`, rect: { ...rect }, blob: item.screenshotBlob }
			: undefined;

	return {
		capture: {
			id: item.id,
			rect,
			modelLabel: item.modelLabel,
			modelOverride,
			latex: item.latex,
			comment,
			ocrNote
		},
		legacyImage
	};
}

export function parsePersistedCanvasState(value: unknown): PersistedCanvasState | null {
	if (typeof value !== 'object' || value === null) return null;
	const record = value as Record<string, unknown>;
	if (!Array.isArray(record.strokes) || !isValidCamera(record.camera)) {
		return null;
	}

	const strokes = record.strokes.filter(isValidStroke);
	const rawCaptures = Array.isArray(record.captures) ? record.captures : [];
	const captures: PersistedCaptureGroup[] = [];
	const images: PersistedCanvasImage[] = [];

	const rawImages = Array.isArray(record.images) ? record.images : [];
	for (const entry of rawImages) {
		const parsed = parsePersistedImage(entry);
		if (parsed) {
			images.push(parsed);
		}
	}

	for (const entry of rawCaptures) {
		const parsed = parsePersistedCapture(entry);
		if (parsed) {
			captures.push(parsed.capture);
			if (parsed.legacyImage) {
				images.push(parsed.legacyImage);
			}
		}
	}

	const captureIds = new Set(captures.map((c) => c.id));
	const rawLinks = Array.isArray(record.links) ? record.links : [];
	const links: PersistedCaptureLink[] = [];
	for (const entry of rawLinks) {
		const parsed = parsePersistedLink(entry);
		if (parsed && captureIds.has(parsed.fromId) && captureIds.has(parsed.toId)) {
			links.push(parsed);
		}
	}

	return {
		strokes,
		camera: {
			x: record.camera.x,
			y: record.camera.y,
			zoom: record.camera.zoom
		},
		captures,
		links,
		images,
		updatedAt: isFiniteNumber(record.updatedAt) ? record.updatedAt : Date.now()
	};
}

export function orderByIds<T extends { id: string }>(items: readonly T[], order: unknown): T[] {
	const byId = new Map<string, T>();
	for (const item of items) {
		byId.set(item.id, item);
	}
	const ordered: T[] = [];
	if (Array.isArray(order)) {
		for (const id of order) {
			if (typeof id === 'string') {
				const found = byId.get(id);
				if (found) {
					ordered.push(found);
					byId.delete(id);
				}
			}
		}
	}
	for (const remaining of byId.values()) {
		ordered.push(remaining);
	}
	return ordered;
}

export function parseImageSizes(value: unknown): Record<string, number> {
	if (typeof value !== 'object' || value === null) return {};
	const record = value as Record<string, unknown>;
	const sizes: Record<string, number> = {};
	for (const [id, size] of Object.entries(record)) {
		if (isFiniteNumber(size) && size >= 0) {
			sizes[id] = size;
		}
	}
	return sizes;
}
