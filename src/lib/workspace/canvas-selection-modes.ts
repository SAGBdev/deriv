import type { StorageSlice } from '#lib/canvas/storage.ts';
import type { Rect } from '#lib/canvas/types.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';

export interface CanvasSelectionModesStatePort {
	selectedCaptureIds: string[];
	readonly selectedCaptureSet: ReadonlySet<string>;
	selectedImageIds: string[];
	hoveredImageId: string | null;
	selectedLinkId: string | null;
	hoveredLinkId: string | null;
	readonly hasSelection: boolean;
	openChainId: string | null;
	zoomedChainId: string | null;
	movingCaptureId: string | null;
	linkingFromCaptureId: string | null;
	draftCaptureRect: Rect | null;
}

export type CanvasSelectionModesDocPort = Pick<
	CanvasDocumentState,
	| 'captureGroups'
	| 'links'
	| 'chains'
	| 'canCreateLink'
	| 'createLink'
	| 'deleteLink'
	| 'unlinkCapture'
	| 'closeCapturePopovers'
>;

export interface CanvasSelectionModesViewportPort {
	scheduleRender: () => void;
}

export interface CanvasSelectionModesPersistencePort {
	schedulePersist: (...slices: StorageSlice[]) => void;
}

export interface CanvasSelectionModesContext {
	doc: CanvasSelectionModesDocPort;
	state: CanvasSelectionModesStatePort;
	viewport: CanvasSelectionModesViewportPort;
	persistence: CanvasSelectionModesPersistencePort;
	announce: (message: string) => void;
}

export class CanvasSelectionModes {
	private hiddenCaptureIds: string[] = [];
	private readonly ctx: CanvasSelectionModesContext;

	constructor(ctx: CanvasSelectionModesContext) {
		this.ctx = ctx;
	}

	clearHiddenCaptureIds(): void {
		this.hiddenCaptureIds = [];
	}

	toggleMoveMode = (id: string): void => {
		if (this.ctx.state.movingCaptureId === id) {
			this.exitMoveMode();
			return;
		}
		if (!this.ctx.doc.captureGroups.some((g) => g.id === id)) return;
		this.ctx.state.linkingFromCaptureId = null;
		this.selectCapture(id);
		this.ctx.state.movingCaptureId = id;
		this.ctx.announce(
			'Move mode active. Use arrow keys or directional buttons to move capture. Press Enter or Escape to finish.'
		);
	};

	exitMoveMode = (announceExit = true): void => {
		if (this.ctx.state.movingCaptureId === null) return;
		this.ctx.state.movingCaptureId = null;
		if (announceExit) this.ctx.announce('Exited move mode.');
	};

	toggleLinkPicker = (fromId: string): void => {
		if (this.ctx.state.linkingFromCaptureId === fromId) {
			this.cancelLinkPicker();
			return;
		}
		if (!this.ctx.doc.captureGroups.some((g) => g.id === fromId)) return;
		this.ctx.state.movingCaptureId = null;
		this.selectCapture(fromId);
		this.ctx.state.linkingFromCaptureId = fromId;
		const targets = this.ctx.doc.captureGroups.filter((g) =>
			this.ctx.doc.canCreateLink(fromId, g.id)
		);
		this.ctx.announce(
			targets.length > 0
				? `Link mode active. ${targets.length} target ${targets.length === 1 ? 'capture' : 'captures'} available. Choose a target or click a capture on the canvas.`
				: 'Link mode active. No other eligible captures available to link.'
		);
	};

	cancelLinkPicker = (announceCancel = true): void => {
		if (this.ctx.state.linkingFromCaptureId === null) return;
		this.ctx.state.linkingFromCaptureId = null;
		if (announceCancel) this.ctx.announce('Cancelled link selection.');
	};

	completeLinkSelection = (toId: string): boolean => {
		const fromId = this.ctx.state.linkingFromCaptureId;
		if (!fromId) return false;
		const created = this.createLink(fromId, toId);
		this.ctx.state.linkingFromCaptureId = null;
		if (created) this.ctx.announce('Linked captures into a derivation chain.');
		return created;
	};

	createLink = (fromId: string, toId: string, label = ''): boolean => {
		if (!this.ctx.doc.canCreateLink(fromId, toId)) return false;
		const joined = this.ctx.doc.createLink(fromId, toId, label);
		if (joined) this.ctx.state.openChainId = joined.id;
		this.ctx.state.selectedLinkId = null;
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
		return true;
	};

	deleteLink = (linkId: string): void => {
		if (!this.ctx.doc.deleteLink(linkId)) return;
		if (this.ctx.state.selectedLinkId === linkId) this.ctx.state.selectedLinkId = null;
		this.syncOpenChainState();
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
	};

	unlinkCapture = (captureId: string): void => {
		if (!this.ctx.doc.unlinkCapture(captureId)) return;
		this.pruneActiveModes();
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
	};

	selectCapture = (id: string): void => {
		if (!this.ctx.state.selectedCaptureSet.has(id)) this.ctx.state.selectedCaptureIds = [id];
		this.ctx.state.selectedImageIds = [];
		this.ctx.state.selectedLinkId = null;
		this.ctx.viewport.scheduleRender();
	};

	syncOpenChainState(): void {
		const validIds = new Set(this.ctx.doc.chains.map((c) => c.id));
		if (this.ctx.state.openChainId && !validIds.has(this.ctx.state.openChainId)) {
			this.ctx.state.openChainId = null;
		}
		if (this.ctx.state.zoomedChainId && !validIds.has(this.ctx.state.zoomedChainId)) {
			this.ctx.state.zoomedChainId = null;
		}
	}

	pruneActiveModes(): void {
		const groups = this.ctx.doc.captureGroups;
		if (
			this.ctx.state.movingCaptureId &&
			!groups.some((g) => g.id === this.ctx.state.movingCaptureId)
		) {
			this.ctx.state.movingCaptureId = null;
		}
		if (
			this.ctx.state.linkingFromCaptureId &&
			!groups.some((g) => g.id === this.ctx.state.linkingFromCaptureId)
		) {
			this.ctx.state.linkingFromCaptureId = null;
		}
		if (
			this.ctx.state.selectedLinkId &&
			!this.ctx.doc.links.some((l) => l.id === this.ctx.state.selectedLinkId)
		) {
			this.ctx.state.selectedLinkId = null;
		}
		this.syncOpenChainState();
	}

	clearUiSelectionState(): void {
		this.ctx.state.selectedImageIds = [];
		this.ctx.state.hoveredImageId = null;
		this.ctx.state.selectedCaptureIds = [];
		this.ctx.state.selectedLinkId = null;
		this.ctx.state.hoveredLinkId = null;
		this.ctx.state.openChainId = null;
		this.ctx.state.zoomedChainId = null;
		this.ctx.state.movingCaptureId = null;
		this.ctx.state.linkingFromCaptureId = null;
		this.ctx.state.draftCaptureRect = null;
	}

	toggleChainPopover = (chainId: string): void => {
		if (this.ctx.state.openChainId === chainId) {
			this.ctx.state.openChainId = null;
			if (this.ctx.state.zoomedChainId === chainId) this.ctx.state.zoomedChainId = null;
		} else {
			this.ctx.state.openChainId = chainId;
		}
	};

	closeChainPopover = (): void => {
		this.ctx.state.openChainId = null;
		this.ctx.state.zoomedChainId = null;
	};

	toggleChainZoom = (chainId: string): void => {
		if (this.ctx.state.zoomedChainId === chainId) {
			this.ctx.state.zoomedChainId = null;
		} else {
			this.ctx.state.openChainId = chainId;
			this.ctx.state.zoomedChainId = chainId;
		}
	};

	closePopover = (id?: string): void => {
		let changed = this.ctx.doc.closeCapturePopovers(id);
		if (
			id === undefined &&
			(this.ctx.state.openChainId !== null || this.ctx.state.zoomedChainId !== null)
		) {
			this.ctx.state.openChainId = null;
			this.ctx.state.zoomedChainId = null;
			changed = true;
		}
		if (changed) this.ctx.viewport.scheduleRender();
	};

	handleEscapeOverlayOrSelection(): void {
		if (this.ctx.state.zoomedChainId !== null) {
			this.ctx.state.zoomedChainId = null;
			return;
		}
		if (this.ctx.state.openChainId !== null) {
			this.ctx.state.openChainId = null;
			return;
		}
		const openGroups = this.ctx.doc.captureGroups.filter((g) => g.open || g.zoomed);
		if (openGroups.length > 0) {
			this.hiddenCaptureIds = openGroups.map((g) => g.id);
			this.closePopover();
		} else if (this.hiddenCaptureIds.length > 0) {
			const restoreSet: Record<string, true> = {};
			for (const id of this.hiddenCaptureIds) {
				restoreSet[id] = true;
			}
			for (const group of this.ctx.doc.captureGroups) {
				if (restoreSet[group.id]) {
					group.open = true;
				}
			}
			this.hiddenCaptureIds = [];
			this.ctx.viewport.scheduleRender();
		} else if (this.ctx.doc.captureGroups.length > 0) {
			for (const group of this.ctx.doc.captureGroups) {
				group.open = true;
			}
			this.ctx.viewport.scheduleRender();
		} else if (this.ctx.state.hasSelection) {
			this.ctx.state.selectedCaptureIds = [];
			this.ctx.state.selectedImageIds = [];
			this.ctx.state.selectedLinkId = null;
			this.ctx.viewport.scheduleRender();
		}
	}
}
