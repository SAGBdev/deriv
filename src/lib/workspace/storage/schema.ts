import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import { parseModelSelectionObject } from '#lib/ocr/selection.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';

export const SCHEMA_VERSION = 1;

export interface CanvasImageWriteEntry {
	id: string;
	blob: Blob;
}

export interface PersistedCaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	modelOverride?: OcrModelSelection | null;
	latex: string;
	ocrNote: string | null;
}

export interface PersistedImageRef {
	id: string;
	rect: Rect;
}

export interface PersistedCanvasImage {
	id: string;
	rect: Rect;
	blob: Blob;
}

export interface PersistedCanvasState {
	strokes: Stroke[];
	camera: Camera;
	captures: PersistedCaptureGroup[];
	images: PersistedCanvasImage[];
	updatedAt: number;
	loadedFromLegacy?: boolean;
}

export interface SaveCanvasStateInput {
	camera: Camera;
	strokes: readonly Stroke[];
	captures: readonly PersistedCaptureGroup[];
	imageRefs: readonly PersistedImageRef[];
}

export interface SaveCanvasStateOptions {
	strokesDirty?: boolean;
}

export interface StoredWorkspaceMeta {
	schemaVersion: number;
	camera: Camera;
	captures: PersistedCaptureGroup[];
	imageRefs: PersistedImageRef[];
	updatedAt: number;
}

export interface StoredWorkspaceStrokes {
	schemaVersion: number;
	strokes: Stroke[];
}

function isFiniteNumber(v: unknown): v is number {
	return typeof v === 'number' && Number.isFinite(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null;
}

function isValidRect(v: unknown): v is Rect {
	return (
		isRecord(v) &&
		isFiniteNumber(v.x) &&
		isFiniteNumber(v.y) &&
		isFiniteNumber(v.width) &&
		isFiniteNumber(v.height)
	);
}

export const cloneRect = (r: Rect): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });

export const cloneCapture = (g: PersistedCaptureGroup): PersistedCaptureGroup => ({
	id: g.id,
	rect: cloneRect(g.rect),
	modelLabel: g.modelLabel,
	modelOverride: g.modelOverride ? { ...g.modelOverride } : null,
	latex: g.latex,
	ocrNote: g.ocrNote
});

export function parseStrokesArray(strokes: unknown): Stroke[] | null {
	if (!Array.isArray(strokes)) return null;
	for (const s of strokes) {
		if (
			!isRecord(s) ||
			typeof s.id !== 'string' ||
			typeof s.color !== 'string' ||
			!isFiniteNumber(s.baseWidth) ||
			!isValidRect(s.bounds) ||
			!Array.isArray(s.points) ||
			!s.points.every(
				(p) =>
					isRecord(p) && isFiniteNumber(p.x) && isFiniteNumber(p.y) && isFiniteNumber(p.pressure)
			)
		) {
			return null;
		}
	}
	return strokes as Stroke[];
}

export function parseMeta(value: unknown): StoredWorkspaceMeta | null {
	if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION) return null;
	const { camera, captures, imageRefs, updatedAt } = value;
	if (
		!isRecord(camera) ||
		!isFiniteNumber(camera.x) ||
		!isFiniteNumber(camera.y) ||
		!isFiniteNumber(camera.zoom) ||
		camera.zoom <= 0 ||
		!Array.isArray(captures) ||
		!Array.isArray(imageRefs)
	) {
		return null;
	}

	const validCaptures: PersistedCaptureGroup[] = [];
	for (const c of captures) {
		if (
			!isRecord(c) ||
			typeof c.id !== 'string' ||
			!isValidRect(c.rect) ||
			typeof c.modelLabel !== 'string' ||
			typeof c.latex !== 'string'
		) {
			return null;
		}
		validCaptures.push({
			id: c.id,
			rect: cloneRect(c.rect),
			modelLabel: c.modelLabel,
			modelOverride: parseModelSelectionObject(c.modelOverride),
			latex: c.latex,
			ocrNote: typeof c.ocrNote === 'string' ? c.ocrNote : null
		});
	}

	const validRefs: PersistedImageRef[] = [];
	for (const r of imageRefs) {
		if (!isRecord(r) || typeof r.id !== 'string' || !isValidRect(r.rect)) return null;
		validRefs.push({ id: r.id, rect: cloneRect(r.rect) });
	}

	return {
		schemaVersion: SCHEMA_VERSION,
		camera: { x: camera.x, y: camera.y, zoom: camera.zoom },
		captures: validCaptures,
		imageRefs: validRefs,
		updatedAt: isFiniteNumber(updatedAt) ? updatedAt : Date.now()
	};
}

export function parseStrokesRecord(value: unknown): Stroke[] | null {
	if (value === undefined) return [];
	if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION) return null;
	return parseStrokesArray(value.strokes);
}

export function parseLegacySnapshot(
	value: unknown
): (StoredWorkspaceMeta & { strokes: Stroke[] }) | null {
	const meta = parseMeta(value);
	if (!meta || !isRecord(value)) return null;
	const strokes = parseStrokesArray(value.strokes);
	if (!strokes) return null;
	return { ...meta, strokes };
}

export function parseImageSizes(value: unknown): Record<string, number> | null {
	if (!isRecord(value) || Array.isArray(value)) return null;
	const sizes: Record<string, number> = {};
	for (const [key, size] of Object.entries(value)) {
		if (!isFiniteNumber(size) || size < 0) return null;
		sizes[key] = size;
	}
	return sizes;
}
