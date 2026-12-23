import type { CanvasDocumentState } from './canvas-document-state.svelte.ts';
import type { CanvasPersistenceManager } from './canvas-persistence-manager.ts';
import type { CanvasUiState } from './canvas-ui-state.svelte.ts';
import type { CanvasViewportAdapter } from './canvas-viewport-adapter.ts';
import type { CanvasControllerHost } from './types.ts';

export type WorkspaceViewportPort = Pick<
	CanvasViewportAdapter,
	| 'hasCanvas'
	| 'refreshCanvasRect'
	| 'getCanvasRect'
	| 'getStageSize'
	| 'fitRects'
	| 'isEventTargetCanvas'
	| 'scheduleRender'
> & {
	readonly canvas: Element | null;
};

export type WorkspacePersistencePort = Pick<
	CanvasPersistenceManager,
	'schedulePersist' | 'markStrokesDirty' | 'markStrokesDeleted' | 'markImagesDirty'
>;

/** Shared dependency bundle passed from CanvasController to workspace collaborators. */
export interface WorkspaceRuntime {
	readonly doc: CanvasDocumentState;
	readonly state: CanvasUiState;
	readonly viewport: WorkspaceViewportPort;
	readonly persistence: WorkspacePersistencePort;
	readonly host: CanvasControllerHost;
	readonly announce: (message: string) => void;
}
