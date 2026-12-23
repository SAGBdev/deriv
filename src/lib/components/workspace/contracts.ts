import type { Camera, Rect } from '#lib/canvas/types.ts';
import type { ActiveModelCacheState } from '#lib/ocr/settings.svelte.ts';
import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
import type { ThemePreference } from '#lib/theme.ts';
import type { DraftCaptureOutcome } from '#lib/workspace/canvas-draft-capture.ts';
import type { CaptureChain } from '#lib/workspace/graph.ts';
import type { CaptureGroup, ChainFormat, WorkspaceMode } from '#lib/workspace/types.ts';

export type PopoverPresentation = 'docked' | 'modal';

export interface CaptureBarActions {
	onRerun: () => void;
	onCopy: () => void;
	onToggleZoom: () => void;
	onDelete: () => void;
	onClose: () => void;
}

export interface CapturePopoverOcrContext {
	activeProviderLabel: string;
	globalModelSummary: string;
	modelOptions: readonly OcrModelOption[];
}

export interface CapturePopoverActions extends CaptureBarActions {
	onLatexChange: (latex: string) => void;
	onChangeModel: (override: OcrModelSelection | null) => void;
	onDblClick: (e: MouseEvent) => void;
}

export interface ChainPopoverActions {
	onSetFormat: (format: ChainFormat) => void;
	onLatexChange: (id: string, latex: string) => void;
	onCommentChange: (id: string, comment: string) => void;
	onRerunCapture: (group: CaptureGroup) => void;
	onUnlinkCapture: (id: string) => void;
	onCopy: () => void;
	onToggleZoom: () => void;
	onClose: () => void;
}

export interface ToolRailState {
	effectiveMode: WorkspaceMode;
	penWidth: number;
	zoomPercent: number;
	canZoomIn?: boolean;
	canZoomOut?: boolean;
	undoCount: number;
	redoCount: number;
	hasContent: boolean;
	hasSelection: boolean;
	settingsOpen: boolean;
	activeModelSummary: string;
	activeModelCacheState?: ActiveModelCacheState;
	themePref: ThemePreference;
	themeLabel: string;
	sidebarThin: boolean;
}

export interface ToolRailActions {
	onSetMode: (mode: WorkspaceMode) => void;
	onSetPenWidth: (width: number) => void;
	onDeleteSelected: () => void;
	onImportScreenshot: () => void;
	onCaptureCamera: () => void;
	onUndo: () => void;
	onRedo: () => void;
	onRequestClear: () => void;
	onFitAll: () => void;
	onZoomIn: () => void;
	onZoomOut: () => void;
	onResetView: () => void;
	onToggleSettings: () => void;
	onCycleTheme: () => void;
	onToggleSidebar: () => void;
}

export interface CaptureTabBarState {
	selectedIds: ReadonlySet<string>;
	openIds?: ReadonlySet<string>;
	zoomedCaptureId?: string | null;
	copiedCaptureId?: string | null;
	movingCaptureId?: string | null;
	linkingFromCaptureId?: string | null;
	eligibleLinkTargets?: CaptureGroup[];
	viewportWidth?: number;
	viewportHeight?: number;
}

export interface CaptureTabBarActions {
	onSelect: (id: string) => void;
	onStartDrag: (e: PointerEvent, group: CaptureGroup) => void;
	onMoveDrag: (e: PointerEvent) => void;
	onFinishDrag: (e: PointerEvent) => void;
	onStartLink: (e: PointerEvent, group: CaptureGroup) => void;
	onMoveLink: (e: PointerEvent) => void;
	onFinishLink: (e: PointerEvent) => void;
	onToggleMoveMode?: (id: string) => void;
	onNudgeCapture?: (id: string, dx: number, dy: number) => void;
	onExitMoveMode?: () => void;
	onToggleLinkPicker?: (id: string) => void;
	onCompleteLink?: (toId: string) => boolean;
	onCancelLinkPicker?: () => void;
	onRerun: (group: CaptureGroup) => void;
	onCopy: (group: CaptureGroup) => void;
	onToggleZoom: (id: string) => void;
	onDelete: (id: string) => void;
	onToggleOpen: (id: string) => void;
}

export interface CapturePopoverController {
	updateCaptureLatex: (id: string, latex: string) => void;
	setCaptureModelOverride: (group: CaptureGroup, override: OcrModelSelection | null) => void;
	handlePopoverDblClick: (e: MouseEvent, group: CaptureGroup) => void;
	rerunCaptureGroup: (group: CaptureGroup) => void;
	copyForLlm: (group: CaptureGroup) => Promise<void>;
	toggleCaptureZoom: (id: string) => void;
	deleteCaptureGroup: (id: string) => void;
	closePopover: (id?: string) => void;
}

export interface ChainPopoverController {
	setChainFormat: (format: ChainFormat) => void;
	updateCaptureLatex: (id: string, latex: string) => void;
	updateCaptureComment: (id: string, comment: string) => void;
	rerunCaptureGroup: (group: CaptureGroup) => void;
	unlinkCapture: (id: string) => void;
	copyChainOutput: (chain: CaptureChain) => Promise<void>;
	toggleChainZoom: (id: string) => void;
	closeChainPopover: () => void;
}

export interface CanvasStageController {
	readonly captureGroups: CaptureGroup[];
	readonly chains: CaptureChain[];
	readonly effectiveMode: WorkspaceMode;
	readonly strokeCount: number;
	readonly isDragOver: boolean;
	readonly viewportWidth: number;
	readonly viewportHeight: number;
	readonly camera: Camera;
	readonly spacePressed: boolean;
	readonly isPanning: boolean;
	readonly hasHoverTarget: boolean;
	readonly selectedImageIds: readonly string[];
	readonly draftCaptureRect: Rect | null;
	readonly hasContent: boolean;
	readonly selectedCaptureSet: ReadonlySet<string>;
	readonly openCaptureSet: ReadonlySet<string>;
	readonly zoomedCaptureId: string | null;
	readonly copiedCaptureId: string | null;
	readonly movingCaptureId: string | null;
	readonly linkingFromCaptureId: string | null;
	readonly openChainId: string | null;
	attachCanvas: (node: HTMLCanvasElement) => () => void;
	handleDragOver: (e: DragEvent) => void;
	handleDragLeave: (e: DragEvent) => void;
	handleDrop: (e: DragEvent) => void;
	handlePointerDown: (e: PointerEvent) => void;
	handlePointerMove: (e: PointerEvent) => void;
	finishPointer: (e: PointerEvent) => void;
	handleCanvasDblClick: (e: MouseEvent) => void;
	handleWheel: (e: WheelEvent) => void;
	captureSelectedOrStartDraft: () => void;
	commitDraftCapture: () => void;
	nudgeDraftCapture: (dx: number, dy: number) => void;
	resizeDraftCapture: (dw: number, dh: number) => void;
	cancelDraftCapture: (announceCancel?: boolean) => void;
	setDraftCaptureSettledHandler: (
		handler:
			| ((
					outcome: DraftCaptureOutcome,
					group: CaptureGroup | null,
					announceCancel: boolean
			  ) => void)
			| null
	) => void;
	importImageBlob: (blob: Blob) => Promise<void>;
	panBy: (dx: number, dy: number) => void;
	resetView: () => void;
	getEligibleLinkTargets: (fromId: string) => CaptureGroup[];
	selectCapture: (id: string) => void;
	startHandleDrag: (e: PointerEvent, group: CaptureGroup) => void;
	moveHandleDrag: (e: PointerEvent) => void;
	finishHandleDrag: (e: PointerEvent) => void;
	startHandleLinkDrag: (e: PointerEvent, group: CaptureGroup) => void;
	moveHandleLinkDrag: (e: PointerEvent) => void;
	finishHandleLinkDrag: (e: PointerEvent) => void;
	consumeLastHandleDragMoved: () => boolean;
	toggleMoveMode: (id: string) => void;
	nudgeCapture: (id: string, dx: number, dy: number) => void;
	exitMoveMode: (announceExit?: boolean) => void;
	consumeLastLinkDragMoved: () => boolean;
	toggleLinkPicker: (fromId: string) => void;
	completeLinkSelection: (toId: string) => boolean;
	cancelLinkPicker: (announceCancel?: boolean) => void;
	rerunCaptureGroup: (group: CaptureGroup) => void;
	copyForLlm: (group: CaptureGroup) => Promise<void>;
	toggleCaptureZoom: (id: string) => void;
	deleteCaptureGroup: (id: string) => void;
	toggleCapturePopover: (id: string) => void;
	toggleChainPopover: (chainId: string) => void;
}

export interface InspectorController extends CapturePopoverController, ChainPopoverController {
	readonly captureGroups: CaptureGroup[];
	readonly chains: CaptureChain[];
	readonly openCaptureSet: ReadonlySet<string>;
	readonly zoomedCaptureId: string | null;
	readonly copiedCaptureId: string | null;
	readonly transitioningCaptureId: string | null;
	readonly selectedCaptureSet: ReadonlySet<string>;
	readonly openChainId: string | null;
	readonly zoomedChainId: string | null;
	readonly copiedChainId: string | null;
	readonly chainFormat: ChainFormat;
	focusCapture: (id: string) => void;
	focusChain: (chainId: string) => void;
}

export function createCapturePopoverActions(
	controller: CapturePopoverController,
	group: CaptureGroup
): CapturePopoverActions {
	return {
		onLatexChange: (latex) => controller.updateCaptureLatex(group.id, latex),
		onChangeModel: (override) => controller.setCaptureModelOverride(group, override),
		onDblClick: (e) => controller.handlePopoverDblClick(e, group),
		onRerun: () => controller.rerunCaptureGroup(group),
		onCopy: () => void controller.copyForLlm(group),
		onToggleZoom: () => controller.toggleCaptureZoom(group.id),
		onDelete: () => controller.deleteCaptureGroup(group.id),
		onClose: () => controller.closePopover(group.id)
	};
}

export function createChainPopoverActions(
	controller: ChainPopoverController,
	chain: CaptureChain
): ChainPopoverActions {
	return {
		onSetFormat: controller.setChainFormat,
		onLatexChange: controller.updateCaptureLatex,
		onCommentChange: controller.updateCaptureComment,
		onRerunCapture: controller.rerunCaptureGroup,
		onUnlinkCapture: controller.unlinkCapture,
		onCopy: () => void controller.copyChainOutput(chain),
		onToggleZoom: () => controller.toggleChainZoom(chain.id),
		onClose: controller.closeChainPopover
	};
}
