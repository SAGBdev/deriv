import type { Point, Rect, Stroke } from '#lib/canvas/types.ts';
import type { OcrInput, OcrProgress } from '#lib/ocr/types.ts';

export const PEN_SIZES = [
	{ label: 'S', width: 2.5 },
	{ label: 'M', width: 4 },
	{ label: 'L', width: 6 }
] as const;

export type PenSize = (typeof PEN_SIZES)[number];

export interface CaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	latex: string;
	ocrNote: string | null;
	ocrError: string | null;
	ocrProgress: OcrProgress | null;
	isRecognizing: boolean;
	open: boolean;
	zoomed: boolean;
	copied: boolean;
	screenshotCanvas?: HTMLCanvasElement;
	screenshotRegion?: OcrInput;
	persistedScreenshotBlob?: Blob;
}

export interface PopoverLayout {
	inline: boolean;
	left: number;
	top: number;
	width: number | null;
	height: number | null;
}

export interface HistorySnapshot {
	strokes: Stroke[];
	captureGroups: CaptureGroup[];
}

export interface DragGroupItem {
	id: string;
	origRect: Rect;
}

export interface GroupDragState {
	startWorld: { x: number; y: number };
	items: DragGroupItem[];
	origStrokes: { stroke: Stroke; origPoints: Point[]; origBounds: Rect }[];
	toggleOnClickId: string | null;
	undoTaken: boolean;
	moved: boolean;
}

export interface ShrinkAnim {
	from: Rect;
	to: Rect;
	start: number;
	duration: number;
}

export interface CopiedCaptureItem {
	rect: Rect;
	modelLabel: string;
	latex: string;
	ocrNote: string | null;
	screenshotCanvas?: HTMLCanvasElement;
	screenshotRegion?: OcrInput;
	persistedScreenshotBlob?: Blob;
}

export interface CopiedCaptureBundle {
	bounds: Rect;
	items: CopiedCaptureItem[];
	strokes: Stroke[];
}
