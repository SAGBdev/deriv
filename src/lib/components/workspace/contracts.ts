import type { ActiveModelCacheState } from '#lib/ocr/cache-store.svelte.ts';
import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
import type { ThemePreference } from '#lib/theme.ts';
import type { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';
import type { CanvasImage, CaptureGroup, WorkspaceMode } from '#lib/workspace/types.ts';

export interface CaptureBarActions {
	onRerun: () => void;
	onCopy: () => void;
	onDelete: () => void;
	onClose: () => void;
}

export interface CapturePopoverOcrContext {
	activeProviderLabel: string;
	globalModelSummary: string;
	modelOptions: readonly OcrModelOption[];
}

export interface CaptureReorderControls {
	isFirst: boolean;
	isLast: boolean;
	onMove: (direction: 'up' | 'down', source: 'button' | 'keyboard') => void;
}

export interface CapturePopoverActions extends CaptureBarActions {
	onLatexChange: (latex: string) => void;
	onChangeModel: (override: OcrModelSelection | null) => void;
	onDblClick: (e: MouseEvent) => void;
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
	singleKeyShortcuts?: boolean;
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
	copiedCaptureId?: string | null;
	movingCaptureId?: string | null;
	viewportWidth?: number;
	viewportHeight?: number;
}

export interface ImageTabBarState {
	selectedIds: ReadonlySet<string>;
	movingImageId?: string | null;
	viewportWidth?: number;
	viewportHeight?: number;
}

export interface ImageTabBarActions {
	onSelect: (id: string) => void;
	onStartDrag: (e: PointerEvent, image: CanvasImage) => void;
	onMoveDrag: (e: PointerEvent) => void;
	onFinishDrag: (e: PointerEvent) => void;
	onToggleMoveMode?: (id: string) => void;
	onNudgeImage?: (id: string, dx: number, dy: number) => void;
	onExitMoveMode?: () => void;
	onDelete: (id: string) => void;
}

export interface CaptureTabBarActions {
	onSelect: (id: string) => void;
	onStartDrag: (e: PointerEvent, group: CaptureGroup) => void;
	onMoveDrag: (e: PointerEvent) => void;
	onFinishDrag: (e: PointerEvent) => void;
	onToggleMoveMode?: (id: string) => void;
	onNudgeCapture?: (id: string, dx: number, dy: number) => void;
	onExitMoveMode?: () => void;
	onRerun: (group: CaptureGroup) => void;
	onCopy: (group: CaptureGroup) => void;
	onDelete: (id: string) => void;
	onToggleOpen: (id: string) => void;
}

export type CapturePopoverController = Pick<
	CanvasController,
	| 'updateCaptureLatex'
	| 'setCaptureModelOverride'
	| 'handlePopoverDblClick'
	| 'rerunCaptureGroup'
	| 'copyForLlm'
	| 'deleteCaptureGroup'
	| 'closePopover'
>;

export type InspectorController = Pick<
	CanvasController,
	| keyof CapturePopoverController
	| 'images'
	| 'captureGroups'
	| 'openCaptureSet'
	| 'copiedCaptureId'
	| 'selectedCaptureSet'
	| 'selectedImageSet'
	| 'focusCapture'
	| 'focusImage'
	| 'reorderCapture'
	| 'copyAllForLlm'
>;

export type CaptureTabBarStateController = Pick<
	CanvasController,
	| 'selectedCaptureSet'
	| 'openCaptureSet'
	| 'copiedCaptureId'
	| 'movingCaptureId'
	| 'viewportWidth'
	| 'viewportHeight'
>;

export type CaptureTabBarActionsController = Pick<
	CanvasController,
	| 'selectCapture'
	| 'startHandleDrag'
	| 'moveHandleDrag'
	| 'finishHandleDrag'
	| 'toggleMoveMode'
	| 'nudgeCapture'
	| 'exitMoveMode'
	| 'rerunCaptureGroup'
	| 'copyForLlm'
	| 'deleteCaptureGroup'
	| 'toggleCapturePopover'
>;

export function createCaptureTabBarState(
	controller: CaptureTabBarStateController
): CaptureTabBarState {
	return {
		selectedIds: controller.selectedCaptureSet,
		openIds: controller.openCaptureSet,
		copiedCaptureId: controller.copiedCaptureId,
		movingCaptureId: controller.movingCaptureId,
		viewportWidth: controller.viewportWidth,
		viewportHeight: controller.viewportHeight
	};
}

export function createCaptureTabBarActions(
	controller: CaptureTabBarActionsController
): CaptureTabBarActions {
	return {
		onSelect: controller.selectCapture,
		onStartDrag: controller.startHandleDrag,
		onMoveDrag: controller.moveHandleDrag,
		onFinishDrag: controller.finishHandleDrag,
		onToggleMoveMode: controller.toggleMoveMode,
		onNudgeCapture: controller.nudgeCapture,
		onExitMoveMode: () => controller.exitMoveMode(),
		onRerun: controller.rerunCaptureGroup,
		onCopy: (group: CaptureGroup) => void controller.copyForLlm(group),
		onDelete: controller.deleteCaptureGroup,
		onToggleOpen: controller.toggleCapturePopover
	};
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
		onDelete: () => controller.deleteCaptureGroup(group.id),
		onClose: () => controller.closePopover(group.id)
	};
}
