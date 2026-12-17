import type { OcrInput, OcrModelSelection, OcrProgress } from '#lib/ocr/types.ts';

/**
 * Axis-aligned rectangle in normalized [0, 1] image coordinates.
 */
export interface NormalizedRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface StagedImage {
	blob: Blob;
	objectUrl: string;
	width: number;
	height: number;
	name?: string;
}

export type SimpleTurnStatus = 'running' | 'done' | 'error' | 'cancelled';

export type SimpleCopyMode = 'llm' | 'raw';

export interface SimpleTurn {
	id: string;
	createdAt: number;
	imageUrl: string;
	input: OcrInput;
	wasCropped: boolean;
	modelOverride: OcrModelSelection | null;
	modelLabel: string;
	status: SimpleTurnStatus;
	progress: OcrProgress | null;
	latex: string;
	durationMs: number | null;
	note: string | null;
	error: string | null;
	copiedMode: SimpleCopyMode | null;
}
