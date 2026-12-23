import type { Camera, Rect, Stroke } from '#lib/canvas/types.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';

export const DB_NAME = 'deriv-v1';
export const DB_VERSION = 2;
export const STORE_NAME = 'scratchpad';
export const STROKES_STORE = 'strokes';
export const IMAGES_STORE = 'images';
export const DEFAULT_KEY = 'default';
export const SCHEMA_VERSION = 2;

export type StorageSlice = 'camera' | 'strokes' | 'captures' | 'links' | 'images';

export const SLICE_KEYS = {
	camera: 'camera',
	strokes: 'strokes',
	captures: 'captures',
	links: 'links',
	images: 'images',
	strokeOrder: 'strokeOrder',
	imageOrder: 'imageOrder',
	imageSizes: 'imageSizes',
	meta: 'meta'
} as const;

export const MAX_PERSISTED_SCREENSHOT_BYTES = 10 * 1024 * 1024;

export interface StrokeDeltaInput {
	put: readonly Stroke[];
	deleteIds: readonly string[];
	order: readonly string[];
}

export interface ImageDeltaInput {
	put: readonly PersistedCanvasImage[];
	deleteIds: readonly string[];
	order: readonly string[];
	sizesById?: Readonly<Record<string, number>>;
}

export interface SaveCanvasSlicesInput {
	camera?: Camera;
	strokes?: readonly Stroke[];
	strokeDelta?: StrokeDeltaInput;
	captures?: readonly PersistedCaptureGroup[];
	links?: readonly PersistedCaptureLink[];
	images?: readonly PersistedCanvasImage[];
	imageDelta?: ImageDeltaInput;
}

export interface PersistedCaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	modelOverride?: OcrModelSelection | null;
	latex: string;
	comment?: string;
	ocrNote: string | null;
}

export interface PersistedCaptureLink {
	id: string;
	fromId: string;
	toId: string;
	label: string;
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
	links: PersistedCaptureLink[];
	images: PersistedCanvasImage[];
	updatedAt: number;
}
