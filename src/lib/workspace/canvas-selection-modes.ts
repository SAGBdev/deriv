import type { WorkspaceRuntime } from './workspace-runtime.ts';

export type SelectionModesRuntime = Pick<
	WorkspaceRuntime,
	'doc' | 'state' | 'viewport' | 'persistence' | 'announce'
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

export function cancelLinkPicker(rt: SelectionModesRuntime, announceCancel = true): void {
	if (rt.state.linkingFromCaptureId === null) return;
	rt.state.setLinkingFromCaptureId(null);
	if (announceCancel) rt.announce('Cancelled link selection.');
}

export function toggleLinkPicker(rt: SelectionModesRuntime, fromId: string): void {
	if (rt.state.linkingFromCaptureId === fromId) {
		cancelLinkPicker(rt);
		return;
	}
	if (!rt.doc.captureGroups.some((g) => g.id === fromId)) return;
	selectCapture(rt, fromId);
	rt.state.setLinkingFromCaptureId(fromId);
	const targets = rt.doc.captureGroups.filter((g) => rt.doc.canCreateLink(fromId, g.id));
	rt.announce(
		targets.length > 0
			? `Link mode active. ${targets.length} target ${targets.length === 1 ? 'capture' : 'captures'} available. Choose a target or click a capture on the canvas.`
			: 'Link mode active. No other eligible captures available to link.'
	);
}

export function createLink(
	rt: SelectionModesRuntime,
	fromId: string,
	toId: string,
	label = ''
): boolean {
	if (!rt.doc.canCreateLink(fromId, toId)) return false;
	const joined = rt.doc.createLink(fromId, toId, label);
	if (joined) rt.state.openChain(joined.id);
	rt.state.clearSelectedLink();
	rt.viewport.scheduleRender();
	rt.persistence.schedulePersist('links');
	return true;
}

export function completeLinkSelection(rt: SelectionModesRuntime, toId: string): boolean {
	const fromId = rt.state.linkingFromCaptureId;
	if (!fromId) return false;
	const created = createLink(rt, fromId, toId);
	rt.state.setLinkingFromCaptureId(null);
	if (created) rt.announce('Linked captures into a derivation chain.');
	return created;
}

export function syncOpenChainState(rt: SelectionModesRuntime): void {
	rt.state.pruneChainOverlays(new Set(rt.doc.chains.map((c) => c.id)));
}

export function pruneActiveModes(rt: SelectionModesRuntime): void {
	const groups = rt.doc.captureGroups;
	if (rt.state.movingCaptureId && !groups.some((g) => g.id === rt.state.movingCaptureId)) {
		rt.state.setMovingCaptureId(null);
	}
	if (rt.state.movingImageId && !rt.doc.images.some((img) => img.id === rt.state.movingImageId)) {
		rt.state.setMovingImageId(null);
	}
	if (
		rt.state.linkingFromCaptureId &&
		!groups.some((g) => g.id === rt.state.linkingFromCaptureId)
	) {
		rt.state.setLinkingFromCaptureId(null);
	}
	if (rt.state.selectedLinkId && !rt.doc.links.some((l) => l.id === rt.state.selectedLinkId)) {
		rt.state.clearSelectedLink();
	}
	rt.state.pruneCaptureOverlays(new Set(groups.map((g) => g.id)));
	syncOpenChainState(rt);
}

export function deleteLink(rt: SelectionModesRuntime, linkId: string): void {
	if (!rt.doc.deleteLink(linkId)) return;
	rt.state.clearSelectedLink(linkId);
	syncOpenChainState(rt);
	rt.viewport.scheduleRender();
	rt.persistence.schedulePersist('links');
}

export function unlinkCapture(rt: SelectionModesRuntime, captureId: string): void {
	if (!rt.doc.unlinkCapture(captureId)) return;
	pruneActiveModes(rt);
	rt.viewport.scheduleRender();
	rt.persistence.schedulePersist('links');
}

export function closePopover(rt: SelectionModesRuntime, id?: string): void {
	let changed = rt.state.closeCapturePopovers(id);
	if (id === undefined && (rt.state.openChainId !== null || rt.state.zoomedChainId !== null)) {
		rt.state.closeChainOverlays();
		changed = true;
	}
	if (changed) rt.viewport.scheduleRender();
}

export function handleEscapeOverlayOrSelection(rt: SelectionModesRuntime): void {
	if (rt.state.zoomedChainId !== null) {
		rt.state.clearZoomedChain();
		return;
	}
	if (rt.state.openChainId !== null) {
		rt.state.closeChainOverlays();
		return;
	}
	const openGroups = rt.doc.captureGroups.filter(
		(g) => rt.state.openCaptureSet.has(g.id) || rt.state.zoomedCaptureId === g.id
	);
	const hiddenCaptureIds = rt.state.getHiddenCaptureIds();
	if (openGroups.length > 0) {
		rt.state.setHiddenCaptureIds(openGroups.map((g) => g.id));
		closePopover(rt);
	} else if (hiddenCaptureIds.length > 0) {
		const validIds = new Set(rt.doc.captureGroups.map((g) => g.id));
		rt.state.openCaptures(hiddenCaptureIds.filter((id) => validIds.has(id)));
		rt.state.clearHiddenCaptureIds();
		rt.viewport.scheduleRender();
	} else if (rt.doc.captureGroups.length > 0) {
		rt.state.openCaptures(rt.doc.captureGroups.map((g) => g.id));
		rt.viewport.scheduleRender();
	} else if (rt.state.hasSelection) {
		rt.state.clearSelection();
		rt.viewport.scheduleRender();
	}
}
