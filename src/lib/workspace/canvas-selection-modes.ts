import type { WorkspaceRuntime } from './workspace-runtime.ts';

export type SelectionModesRuntime = Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'announce'
>;

export function selectCapture(rt: SelectionModesRuntime, id: string): void {
	if (!rt.doc.captureGroups.some((g) => g.id === id)) return;
	rt.state.selectCapture(id);
	rt.viewport.scheduleRender();
}

export function selectImage(rt: SelectionModesRuntime, id: string): void {
	if (!rt.doc.images.some((img) => img.id === id)) return;
	rt.state.selectImage(id);
	rt.viewport.scheduleRender();
}

export function focusCaptureSelection(rt: SelectionModesRuntime, id: string): void {
	if (!rt.doc.captureGroups.some((g) => g.id === id)) return;
	rt.state.selectSingleCapture(id);
	rt.state.clearHiddenCaptureIds();
	rt.state.openCapture(id);
}

export function focusImageSelection(rt: SelectionModesRuntime, id: string): void {
	if (!rt.doc.images.some((img) => img.id === id)) return;
	rt.state.selectSingleImage(id);
}

export function exitMoveMode(rt: SelectionModesRuntime, announceExit = true): void {
	if (rt.state.movingCaptureId === null && rt.state.movingImageId === null) return;
	rt.state.setMovingCaptureId(null);
	rt.state.setMovingImageId(null);
	if (announceExit) rt.announce('Exited move mode.');
}

export function toggleMoveMode(rt: SelectionModesRuntime, id: string): void {
	if (rt.state.movingCaptureId === id) {
		exitMoveMode(rt);
		return;
	}
	if (!rt.doc.captureGroups.some((g) => g.id === id)) return;
	selectCapture(rt, id);
	rt.state.setMovingCaptureId(id);
	rt.announce(
		'Move mode active. Use arrow keys or directional buttons to move capture. Press Enter or Escape to finish.'
	);
}

export function toggleImageMoveMode(rt: SelectionModesRuntime, id: string): void {
	if (rt.state.movingImageId === id) {
		exitMoveMode(rt);
		return;
	}
	if (!rt.doc.images.some((img) => img.id === id)) return;
	selectImage(rt, id);
	rt.state.setMovingImageId(id);
	rt.announce(
		'Move mode active. Use arrow keys or directional buttons to move image. Press Enter or Escape to finish.'
	);
}
export function pruneActiveModes(rt: SelectionModesRuntime): void {
	const groups = rt.doc.captureGroups;
	if (rt.state.movingCaptureId && !groups.some((g) => g.id === rt.state.movingCaptureId)) {
		rt.state.setMovingCaptureId(null);
	}
	if (rt.state.movingImageId && !rt.doc.images.some((img) => img.id === rt.state.movingImageId)) {
		rt.state.setMovingImageId(null);
	}
	rt.state.pruneCaptureOverlays(new Set(groups.map((g) => g.id)));
}

export function closePopover(rt: SelectionModesRuntime, id?: string): void {
	if (rt.state.closeCapturePopovers(id)) {
		rt.viewport.scheduleRender();
	}
}

export function handleEscapeOverlayOrSelection(
	rt: SelectionModesRuntime,
	options?: { dismissOnly?: boolean }
): boolean {
	const openGroups = rt.doc.captureGroups.filter((g) => rt.state.openCaptureSet.has(g.id));
	const hiddenCaptureIds = rt.state.getHiddenCaptureIds();
	if (openGroups.length > 0) {
		rt.state.setHiddenCaptureIds(openGroups.map((g) => g.id));
		closePopover(rt);
		return true;
	}
	if (options?.dismissOnly) {
		return false;
	}
	if (hiddenCaptureIds.length > 0) {
		const validIds = new Set(rt.doc.captureGroups.map((g) => g.id));
		const restorableIds = hiddenCaptureIds.filter((id) => validIds.has(id));
		rt.state.clearHiddenCaptureIds();
		if (restorableIds.length > 0) {
			rt.state.openCaptures(restorableIds);
			rt.viewport.scheduleRender();
			return true;
		}
	}
	if (rt.doc.captureGroups.length > 0) {
		rt.state.openCaptures(rt.doc.captureGroups.map((g) => g.id));
		rt.viewport.scheduleRender();
		return true;
	}
	if (rt.state.hasSelection) {
		rt.state.clearSelection();
		rt.viewport.scheduleRender();
		return true;
	}
	return false;
}
