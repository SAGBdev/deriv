import type { StorageSlice } from './storage.ts';
import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';

export interface CanvasSelectionModesStatePort {
	readonly selectedCaptureSet: ReadonlySet<string>;
	readonly selectedLinkId: string | null;
	readonly hasSelection: boolean;
	readonly openChainId: string | null;
	readonly zoomedChainId: string | null;
	readonly openCaptureSet: ReadonlySet<string>;
	readonly zoomedCaptureId: string | null;
	readonly movingCaptureId: string | null;
	readonly linkingFromCaptureId: string | null;
	selectCapture: (id: string) => void;
	clearSelection: () => void;
	clearSelectedLink: (ifMatchesId?: string) => void;
	openCapture: (captureId: string) => void;
	openCaptures: (captureIds: readonly string[]) => void;
	closeCapturePopovers: (captureId?: string) => boolean;
	pruneCaptureOverlays: (validIds: ReadonlySet<string>) => void;
	openChain: (chainId: string) => void;
	closeChainOverlays: () => void;
	toggleChainPopover: (chainId: string) => void;
	toggleChainZoom: (chainId: string) => void;
	clearZoomedChain: () => void;
	pruneChainOverlays: (validIds: ReadonlySet<string>) => void;
	setMovingCaptureId: (id: string | null) => void;
	setLinkingFromCaptureId: (id: string | null) => void;
	resetTransientUiState: () => void;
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
		this.selectCapture(id);
		this.ctx.state.setMovingCaptureId(id);
		this.ctx.announce(
			'Move mode active. Use arrow keys or directional buttons to move capture. Press Enter or Escape to finish.'
		);
	};

	exitMoveMode = (announceExit = true): void => {
		if (this.ctx.state.movingCaptureId === null) return;
		this.ctx.state.setMovingCaptureId(null);
		if (announceExit) this.ctx.announce('Exited move mode.');
	};

	toggleLinkPicker = (fromId: string): void => {
		if (this.ctx.state.linkingFromCaptureId === fromId) {
			this.cancelLinkPicker();
			return;
		}
		if (!this.ctx.doc.captureGroups.some((g) => g.id === fromId)) return;
		this.selectCapture(fromId);
		this.ctx.state.setLinkingFromCaptureId(fromId);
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
		this.ctx.state.setLinkingFromCaptureId(null);
		if (announceCancel) this.ctx.announce('Cancelled link selection.');
	};

	completeLinkSelection = (toId: string): boolean => {
		const fromId = this.ctx.state.linkingFromCaptureId;
		if (!fromId) return false;
		const created = this.createLink(fromId, toId);
		this.ctx.state.setLinkingFromCaptureId(null);
		if (created) this.ctx.announce('Linked captures into a derivation chain.');
		return created;
	};

	createLink = (fromId: string, toId: string, label = ''): boolean => {
		if (!this.ctx.doc.canCreateLink(fromId, toId)) return false;
		const joined = this.ctx.doc.createLink(fromId, toId, label);
		if (joined) this.ctx.state.openChain(joined.id);
		this.ctx.state.clearSelectedLink();
		this.ctx.viewport.scheduleRender();
		this.ctx.persistence.schedulePersist('links');
		return true;
	};

	deleteLink = (linkId: string): void => {
		if (!this.ctx.doc.deleteLink(linkId)) return;
		this.ctx.state.clearSelectedLink(linkId);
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
		this.ctx.state.selectCapture(id);
		this.ctx.viewport.scheduleRender();
	};

	syncOpenChainState(): void {
		this.ctx.state.pruneChainOverlays(new Set(this.ctx.doc.chains.map((c) => c.id)));
	}

	pruneActiveModes(): void {
		const groups = this.ctx.doc.captureGroups;
		if (
			this.ctx.state.movingCaptureId &&
			!groups.some((g) => g.id === this.ctx.state.movingCaptureId)
		) {
			this.ctx.state.setMovingCaptureId(null);
		}
		if (
			this.ctx.state.linkingFromCaptureId &&
			!groups.some((g) => g.id === this.ctx.state.linkingFromCaptureId)
		) {
			this.ctx.state.setLinkingFromCaptureId(null);
		}
		if (
			this.ctx.state.selectedLinkId &&
			!this.ctx.doc.links.some((l) => l.id === this.ctx.state.selectedLinkId)
		) {
			this.ctx.state.clearSelectedLink();
		}
		this.ctx.state.pruneCaptureOverlays(new Set(groups.map((g) => g.id)));
		this.syncOpenChainState();
	}

	clearUiSelectionState(): void {
		this.ctx.state.resetTransientUiState();
	}

	toggleChainPopover = (chainId: string): void => {
		this.ctx.state.toggleChainPopover(chainId);
	};

	closeChainPopover = (): void => {
		this.ctx.state.closeChainOverlays();
	};

	toggleChainZoom = (chainId: string): void => {
		this.ctx.state.toggleChainZoom(chainId);
	};

	closePopover = (id?: string): void => {
		let changed = this.ctx.state.closeCapturePopovers(id);
		if (
			id === undefined &&
			(this.ctx.state.openChainId !== null || this.ctx.state.zoomedChainId !== null)
		) {
			this.ctx.state.closeChainOverlays();
			changed = true;
		}
		if (changed) this.ctx.viewport.scheduleRender();
	};

	handleEscapeOverlayOrSelection(): void {
		if (this.ctx.state.zoomedChainId !== null) {
			this.ctx.state.clearZoomedChain();
			return;
		}
		if (this.ctx.state.openChainId !== null) {
			this.ctx.state.closeChainOverlays();
			return;
		}
		const openGroups = this.ctx.doc.captureGroups.filter(
			(g) => this.ctx.state.openCaptureSet.has(g.id) || this.ctx.state.zoomedCaptureId === g.id
		);
		if (openGroups.length > 0) {
			this.hiddenCaptureIds = openGroups.map((g) => g.id);
			this.closePopover();
		} else if (this.hiddenCaptureIds.length > 0) {
			const validIds = new Set(this.ctx.doc.captureGroups.map((g) => g.id));
			this.ctx.state.openCaptures(this.hiddenCaptureIds.filter((id) => validIds.has(id)));
			this.hiddenCaptureIds = [];
			this.ctx.viewport.scheduleRender();
		} else if (this.ctx.doc.captureGroups.length > 0) {
			this.ctx.state.openCaptures(this.ctx.doc.captureGroups.map((g) => g.id));
			this.ctx.viewport.scheduleRender();
		} else if (this.ctx.state.hasSelection) {
			this.ctx.state.clearSelection();
			this.ctx.viewport.scheduleRender();
		}
	}
}
