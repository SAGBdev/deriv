import type { DecodedImageSurface } from '#lib/canvas/export.ts';
import type { CanvasMode, Point, Rect, Stroke } from '#lib/canvas/types.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrProgress,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';

export type WorkspaceMode = CanvasMode | 'capture' | 'link';

export interface CanvasControllerHost {
	recognizeWithModel: (
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	) => Promise<OcrResult>;
	getModelLabel: (override: OcrModelSelection | null) => string;
	getActiveModelSummary: () => string;
	getResolvedTheme: () => 'light' | 'dark';
	isSettingsOpen: () => boolean;
	closeSettings: () => void;
	isModalOpen: () => boolean;
	areSingleKeyShortcutsEnabled?: () => boolean;
	requestClear: () => void;
	toggleSidebar: () => void;
	runViewTransition?: (
		apply: () => void,
		onBeforeStart: () => void,
		onFinished: () => void
	) => void;
	openImageFilePicker?: (onFileSelected: (file: File) => void) => void;
	hasOpenNativeDialog?: () => boolean;
	prefersReducedMotion?: () => boolean;
	hasTextSelection?: () => boolean;
}

export const MIN_CAPTURE_SIZE = 8;

export const PEN_SIZES = [
	{ label: 'S', width: 2 },
	{ label: 'M', width: 4.5 },
	{ label: 'L', width: 9 }
] as const;

export type PenSize = (typeof PEN_SIZES)[number];

export type CanvasImageSurface = DecodedImageSurface;

export interface CanvasImage {
	id: string;
	rect: Rect;
	canvas?: CanvasImageSurface;
	persistedBlob?: Blob;
}

export interface CaptureLink {
	id: string;
	fromId: string;
	toId: string;
	label: string;
}

export type ChainFormat = 'aligned' | 'gather' | 'markdown';

export interface CaptureGroup {
	id: string;
	rect: Rect;
	modelLabel: string;
	modelOverride: OcrModelSelection | null;
	latex: string;
	comment: string;
	ocrNote: string | null;
	ocrError: string | null;
	ocrProgress: OcrProgress | null;
	isRecognizing: boolean;
	open: boolean;
	zoomed: boolean;
	copied: boolean;
}

export interface LinkDragState {
	fromId: string;
	currentWorld: { x: number; y: number };
	targetId: string | null;
	invalidTargetId: string | null;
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
	images: CanvasImage[];
	captureGroups: CaptureGroup[];
	links: CaptureLink[];
}

export interface DragGroupItem {
	id: string;
	origRect: Rect;
}

export interface DragCaptureItem extends DragGroupItem {
	group: CaptureGroup;
}

export interface DragImageItem extends DragGroupItem {
	image: CanvasImage;
}

export interface GroupDragState {
	startWorld: { x: number; y: number };
	items: DragCaptureItem[];
	imageItems: DragImageItem[];
	origStrokes: { stroke: Stroke; origPoints: Point[]; origBounds: Rect }[];
	draggedStrokeIds: ReadonlySet<string>;
	offsetX: number;
	offsetY: number;
	toggleOnClick: { kind: 'capture' | 'image'; id: string } | null;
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
	sourceId: string;
	rect: Rect;
	modelLabel: string;
	modelOverride: OcrModelSelection | null;
	latex: string;
	comment: string;
	ocrNote: string | null;
}

export interface CopiedImageItem {
	sourceId?: string;
	rect: Rect;
	canvas?: CanvasImageSurface;
	persistedBlob?: Blob;
}

export interface CopiedCaptureBundle {
	bounds: Rect;
	items: CopiedCaptureItem[];
	images: CopiedImageItem[];
	strokes: Stroke[];
	links: CaptureLink[];
}
