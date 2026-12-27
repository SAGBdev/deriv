export { deleteCanvasDatabase } from './storage/idb-client.ts';
export {
	deleteCanvasImages,
	MAX_PERSISTED_SCREENSHOT_BYTES,
	saveCanvasImages
} from './storage/image-store.ts';
export type {
	CanvasImageWriteEntry,
	PersistedCanvasImage,
	PersistedCanvasState,
	PersistedCaptureGroup,
	PersistedImageRef,
	SaveCanvasStateInput,
	SaveCanvasStateOptions
} from './storage/schema.ts';
export { clearCanvasState, loadCanvasState, saveCanvasState } from './storage/state-store.ts';
