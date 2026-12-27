import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import {
	closeImageSurfaceIfBitmap,
	isImageSurfaceReady,
	type DecodedImageSurface
} from '#lib/canvas/export.ts';
import type { Point, Rect, Stroke } from '#lib/canvas/types.ts';
import type { OcrModelSelection, OcrProgress } from '#lib/ocr/types.ts';
import {
	buildCopiedCaptureBundle,
	collectCapturesForImages as collectCapturesForImagesPure,
	collectStrokesForGroups as collectStrokesForGroupsPure,
	materializePastedBundle
} from './clipboard.ts';
import {
	createHistorySnapshot as createSnapshotFromState,
	pruneSelectionToSnapshot,
	pushBoundedSnapshot
} from './history.ts';
import {
	type CanvasImage,
	type CaptureGroup,
	type CopiedCaptureBundle,
	type DragGroupItem,
	type HistorySnapshot
} from './types.ts';

export interface EntityDiff {
	changedIds: string[];
	removedIds: string[];
}

export interface RestoreSnapshotResult {
	snapshot: HistorySnapshot;
	imageDiff: EntityDiff;
	prunedSelection: {
		selectedCaptureIds: string[];
		selectedImageIds: string[];
	};
}

export interface DeleteSelectionResult {
	deletedCaptureIds: Record<string, true>;
	removedStrokeIds: string[];
	removedImageIds: string[];
	deletedCapturesCount: number;
}

export interface PasteBundleResult {
	strokes: Stroke[];
	images: CanvasImage[];
	captureGroups: CaptureGroup[];
}

export interface DocumentDragSession {
	readonly captureItems: readonly DragGroupItem[];
	readonly imageItems: readonly DragGroupItem[];
	readonly draggedImageIds: ReadonlySet<string>;
	readonly origStrokes: readonly { stroke: Stroke; origPoints: Point[]; origBounds: Rect }[];
	readonly draggedStrokeIds: ReadonlySet<string>;
	offsetX: number;
	offsetY: number;
	undoTaken: boolean;
}

export function diffImages(
	prevImages: readonly CanvasImage[],
	nextImages: readonly CanvasImage[]
): EntityDiff {
	const prevById: Record<string, CanvasImage | undefined> = {};
	for (const img of prevImages) {
		prevById[img.id] = img;
	}
	const nextIds: Record<string, true> = {};
	const changedIds: string[] = [];
	for (const img of nextImages) {
		nextIds[img.id] = true;
		const prev = prevById[img.id];
		if (
			!prev ||
			prev.rect.x !== img.rect.x ||
			prev.rect.y !== img.rect.y ||
			prev.rect.width !== img.rect.width ||
			prev.rect.height !== img.rect.height
		) {
			changedIds.push(img.id);
		}
	}
	const removedIds: string[] = [];
	for (const id of Object.keys(prevById)) {
		if (!nextIds[id]) {
			removedIds.push(id);
		}
	}
	return { changedIds, removedIds };
}

export class CanvasDocumentState {
	strokeCount = $state(0);
	undoCount = $state(0);
	redoCount = $state(0);
	private _images = $state<CanvasImage[]>([]);
	private _captureGroups = $state<CaptureGroup[]>([]);

	// Plain non-reactive array for 60fps pointer drawing without Svelte proxy overhead
	private _strokes: Stroke[] = [];
	private undoStack: HistorySnapshot[] = [];
	private redoStack: HistorySnapshot[] = [];
	private copiedCaptures: CopiedCaptureBundle | null = null;
	private readonly imageBlobs: Record<string, Blob | undefined> = {};
	private _baseSceneVersion = 0;
	strokesVersion = 0;

	readonly captureById = $derived(new SvelteMap(this._captureGroups.map((g) => [g.id, g])));
	readonly hasContent = $derived(
		this.strokeCount > 0 || this._captureGroups.length > 0 || this._images.length > 0
	);

	get images(): readonly CanvasImage[] {
		return this._images;
	}

	get captureGroups(): readonly CaptureGroup[] {
		return this._captureGroups;
	}

	get baseSceneVersion(): number {
		return this._baseSceneVersion;
	}

	get strokes(): Stroke[] {
		return this._strokes;
	}

	setStrokes(nextStrokes: Stroke[], bumpScene = true): void {
		this._strokes = nextStrokes;
		this.strokeCount = nextStrokes.length;
		this.strokesVersion += 1;
		if (bumpScene) {
			this._baseSceneVersion += 1;
		}
	}

	addStroke(stroke: Stroke): void {
		this._strokes.push(stroke);
		this.strokeCount = this._strokes.length;
		this.strokesVersion += 1;
	}

	appendStrokes(strokes: readonly Stroke[]): void {
		if (strokes.length === 0) return;
		this._strokes.push(...strokes);
		this.strokeCount = this._strokes.length;
		this.strokesVersion += 1;
	}

	removeStrokesByIds(ids: Readonly<Record<string, true>>, bumpScene = true): void {
		const prevLen = this._strokes.length;
		this._strokes = this._strokes.filter((s) => !ids[s.id]);
		this.strokeCount = this._strokes.length;
		if (this._strokes.length !== prevLen) {
			this.strokesVersion += 1;
			if (bumpScene) {
				this._baseSceneVersion += 1;
			}
		}
	}

	replaceStrokesById(replacements: Readonly<Record<string, Stroke | undefined>>): void {
		let changed = false;
		for (let i = 0; i < this._strokes.length; i++) {
			const replacement = replacements[this._strokes[i].id];
			if (replacement) {
				this._strokes[i] = replacement;
				changed = true;
			}
		}
		if (changed) {
			this.strokesVersion += 1;
			this._baseSceneVersion += 1;
		}
	}

	clearStrokes(bumpScene = true): string[] {
		const removedIds = this._strokes.map((s) => s.id);
		this._strokes = [];
		this.strokeCount = 0;
		if (removedIds.length > 0) {
			this.strokesVersion += 1;
			if (bumpScene) {
				this._baseSceneVersion += 1;
			}
		}
		return removedIds;
	}

	createSnapshot(): HistorySnapshot {
		return createSnapshotFromState({
			strokes: this._strokes,
			images: this._images,
			captureGroups: this._captureGroups
		});
	}

	pushUndoSnapshot(): void {
		const hadRedo = this.redoStack.length > 0;
		const discardedSurfaces: DecodedImageSurface[] = [];
		for (const snap of this.redoStack) {
			for (const img of snap.images) {
				if (img.canvas) discardedSurfaces.push(img.canvas);
			}
		}
		const oldest = this.undoStack.length > 0 ? this.undoStack[0] : null;
		pushBoundedSnapshot(this.undoStack, this.createSnapshot());
		if (oldest && this.undoStack[0] !== oldest) {
			for (const img of oldest.images) {
				if (img.canvas) discardedSurfaces.push(img.canvas);
			}
		}
		this.redoStack = [];
		this.undoCount = this.undoStack.length;
		this.redoCount = 0;
		this.releaseUnreferencedBitmaps(discardedSurfaces);
		if (hadRedo || Object.keys(this.imageBlobs).length > 0) {
			this.evictUnusedImageBlobs();
		}
	}

	popUndoSnapshot(): HistorySnapshot | undefined {
		const popped = this.undoStack.pop();
		this.undoCount = this.undoStack.length;
		if (popped && Object.keys(this.imageBlobs).length > 0) {
			this.evictUnusedImageBlobs();
		}
		return popped;
	}

	undo(selection: {
		selectedCaptureIds: readonly string[];
		selectedImageIds: readonly string[];
	}): RestoreSnapshotResult | null {
		const previous = this.undoStack.pop();
		if (!previous) return null;
		pushBoundedSnapshot(this.redoStack, this.createSnapshot());
		return this.restoreSnapshot(previous, selection);
	}

	redo(selection: {
		selectedCaptureIds: readonly string[];
		selectedImageIds: readonly string[];
	}): RestoreSnapshotResult | null {
		const next = this.redoStack.pop();
		if (!next) return null;
		pushBoundedSnapshot(this.undoStack, this.createSnapshot());
		return this.restoreSnapshot(next, selection);
	}

	restoreSnapshot(
		snapshot: HistorySnapshot,
		selection: {
			selectedCaptureIds: readonly string[];
			selectedImageIds: readonly string[];
		}
	): RestoreSnapshotResult {
		const imageDiff = diffImages(this._images, snapshot.images);

		this.setStrokes(snapshot.strokes, false);
		this._images = snapshot.images;
		this._baseSceneVersion += 1;
		this._captureGroups = snapshot.captureGroups;

		const prunedSelection = pruneSelectionToSnapshot(
			snapshot,
			selection.selectedCaptureIds,
			selection.selectedImageIds
		);

		this.undoCount = this.undoStack.length;
		this.redoCount = this.redoStack.length;

		return {
			snapshot,
			imageDiff,
			prunedSelection
		};
	}

	applyRestoredState(state: {
		strokes: Stroke[];
		images: CanvasImage[];
		imageBlobs?: ReadonlyMap<string, Blob>;
		captureGroups: CaptureGroup[];
	}): void {
		this.setStrokes(state.strokes, false);
		this._images = state.images;
		for (const key of Object.keys(this.imageBlobs)) {
			delete this.imageBlobs[key];
		}
		if (state.imageBlobs) {
			for (const [id, blob] of state.imageBlobs) {
				this.imageBlobs[id] = blob;
			}
		}
		this._baseSceneVersion += 1;
		this._captureGroups = state.captureGroups;
	}

	addImage(image: CanvasImage): void {
		this._images.push(image);
		this._baseSceneVersion += 1;
	}

	addCaptureGroup(group: CaptureGroup): CaptureGroup {
		this._captureGroups.push(group);
		return this._captureGroups[this._captureGroups.length - 1];
	}

	updateCaptureLatex(id: string, latex: string): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.latex = latex;
		return true;
	}

	startCaptureOcr(id: string, modelLabel: string): CaptureGroup | undefined {
		const group = this.captureById.get(id);
		if (!group) return undefined;
		group.isRecognizing = true;
		group.ocrError = null;
		group.ocrNote = null;
		group.ocrProgress = null;
		group.modelLabel = modelLabel;
		return group;
	}

	setCaptureOcrProgress(id: string, progress: OcrProgress | null): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.ocrProgress = progress;
		return true;
	}

	completeCaptureOcr(id: string, result: { latex: string; note?: string | null }): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.latex = result.latex;
		group.ocrNote = result.note ?? null;
		group.ocrProgress = null;
		group.isRecognizing = false;
		return true;
	}

	failCaptureOcr(id: string, errorMessage: string): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.ocrError = errorMessage;
		group.ocrProgress = null;
		group.isRecognizing = false;
		return true;
	}

	setCaptureModelOverride(id: string, override: OcrModelSelection | null): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.modelOverride = override;
		return true;
	}

	deleteCaptureGroup(id: string): boolean {
		if (!this.captureById.has(id)) return false;
		this.pushUndoSnapshot();
		this._captureGroups = this._captureGroups.filter((g) => g.id !== id);
		return true;
	}

	reorderCapture(
		captureId: string,
		direction: 'up' | 'down',
		listedIds?: ReadonlySet<string>
	): boolean {
		const currentIndex = this._captureGroups.findIndex((g) => g.id === captureId);
		if (currentIndex === -1) return false;
		if (listedIds && !listedIds.has(captureId)) return false;

		const step = direction === 'up' ? -1 : 1;
		let targetIndex = currentIndex + step;
		while (targetIndex >= 0 && targetIndex < this._captureGroups.length) {
			if (!listedIds || listedIds.has(this._captureGroups[targetIndex].id)) {
				break;
			}
			targetIndex += step;
		}

		if (targetIndex < 0 || targetIndex >= this._captureGroups.length) {
			return false;
		}

		this.pushUndoSnapshot();
		const next = [...this._captureGroups];
		const temp = next[currentIndex];
		next[currentIndex] = next[targetIndex];
		next[targetIndex] = temp;
		this._captureGroups = next;
		return true;
	}

	collectCapturesForImages(images: readonly CanvasImage[]): CaptureGroup[] {
		return collectCapturesForImagesPure(images, this._captureGroups);
	}

	collectStrokesForGroups(groups: readonly CaptureGroup[]): Stroke[] {
		return collectStrokesForGroupsPure(groups, this._strokes);
	}

	private translateStroke(
		stroke: Stroke,
		dx: number,
		dy: number,
		origPoints: readonly Point[] = stroke.points,
		origBounds: Rect = stroke.bounds
	): Stroke {
		return {
			...stroke,
			points: origPoints.map((p) => ({
				x: p.x + dx,
				y: p.y + dy,
				pressure: p.pressure
			})),
			bounds: {
				x: origBounds.x + dx,
				y: origBounds.y + dy,
				width: origBounds.width,
				height: origBounds.height
			}
		};
	}

	private applyTranslation(params: {
		captureItems: readonly DragGroupItem[];
		imageItems: readonly DragGroupItem[];
		strokeItems: readonly { stroke: Stroke; origPoints: readonly Point[]; origBounds: Rect }[];
		dx: number;
		dy: number;
	}): { movedStrokeIds: string[]; movedCapturesCount: number; movedImagesCount: number } {
		const { captureItems, imageItems, strokeItems, dx, dy } = params;
		let movedCapturesCount = 0;
		for (const item of captureItems) {
			const group = this.captureById.get(item.id);
			if (group) {
				group.rect = {
					x: item.origRect.x + dx,
					y: item.origRect.y + dy,
					width: item.origRect.width,
					height: item.origRect.height
				};
				movedCapturesCount += 1;
			}
		}
		let movedImagesCount = 0;
		for (const item of imageItems) {
			const image = this._images.find((img) => img.id === item.id);
			if (image) {
				image.rect = {
					x: item.origRect.x + dx,
					y: item.origRect.y + dy,
					width: item.origRect.width,
					height: item.origRect.height
				};
				movedImagesCount += 1;
			}
		}
		const replacements: Record<string, Stroke | undefined> = {};
		const movedStrokeIds: string[] = [];
		for (const item of strokeItems) {
			movedStrokeIds.push(item.stroke.id);
			replacements[item.stroke.id] = this.translateStroke(
				item.stroke,
				dx,
				dy,
				item.origPoints,
				item.origBounds
			);
		}
		if (movedStrokeIds.length > 0) {
			this.replaceStrokesById(replacements);
		} else if (movedImagesCount > 0) {
			this._baseSceneVersion += 1;
		}
		return { movedStrokeIds, movedCapturesCount, movedImagesCount };
	}

	createDragSession(params: {
		groups: readonly CaptureGroup[];
		images: readonly CanvasImage[];
	}): DocumentDragSession {
		const seenCaptureIds: Record<string, true> = {};
		const movingGroups: CaptureGroup[] = [];
		for (const g of params.groups) {
			if (!seenCaptureIds[g.id]) {
				seenCaptureIds[g.id] = true;
				movingGroups.push(g);
			}
		}
		for (const g of this.collectCapturesForImages(params.images)) {
			if (!seenCaptureIds[g.id]) {
				seenCaptureIds[g.id] = true;
				movingGroups.push(g);
			}
		}

		const captureItems: DragGroupItem[] = movingGroups.map((g) => ({
			id: g.id,
			origRect: { ...g.rect }
		}));
		const imageItems: DragGroupItem[] = params.images.map((img) => ({
			id: img.id,
			origRect: { ...img.rect }
		}));
		const draggedImageIds = new SvelteSet(imageItems.map((item) => item.id));
		const origStrokes = this.collectStrokesForGroups(movingGroups).map((s) => ({
			stroke: s,
			origPoints: s.points.map((p) => ({ ...p })),
			origBounds: { ...s.bounds }
		}));
		const draggedStrokeIds = new SvelteSet(origStrokes.map((item) => item.stroke.id));

		return {
			captureItems,
			imageItems,
			draggedImageIds,
			origStrokes,
			draggedStrokeIds,
			offsetX: 0,
			offsetY: 0,
			undoTaken: false
		};
	}

	previewGroupDrag(session: DocumentDragSession, dx: number, dy: number): void {
		if (
			!session.undoTaken &&
			(session.origStrokes.length > 0 ||
				session.imageItems.length > 0 ||
				session.captureItems.length > 0)
		) {
			this.pushUndoSnapshot();
			session.undoTaken = true;
		}
		for (const item of session.captureItems) {
			const group = this.captureById.get(item.id);
			if (group) {
				group.rect = {
					x: item.origRect.x + dx,
					y: item.origRect.y + dy,
					width: item.origRect.width,
					height: item.origRect.height
				};
			}
		}
		session.offsetX = dx;
		session.offsetY = dy;
	}

	commitGroupDrag(session: DocumentDragSession): boolean {
		const hasEntities =
			session.captureItems.length > 0 ||
			session.imageItems.length > 0 ||
			session.origStrokes.length > 0;
		if (!hasEntities) return false;
		if (session.offsetX !== 0 || session.offsetY !== 0) {
			this.applyTranslation({
				captureItems: session.captureItems,
				imageItems: session.imageItems,
				strokeItems: session.origStrokes,
				dx: session.offsetX,
				dy: session.offsetY
			});
		}
		return true;
	}

	cancelGroupDrag(session: DocumentDragSession): void {
		for (const item of session.captureItems) {
			const group = this.captureById.get(item.id);
			if (group) {
				group.rect = { ...item.origRect };
			}
		}
		session.offsetX = 0;
		session.offsetY = 0;
		if (session.undoTaken) {
			this.popUndoSnapshot();
			session.undoTaken = false;
		}
	}

	nudgeCapture(
		id: string,
		worldDx: number,
		worldDy: number
	): {
		moved: boolean;
		movedStrokeIds: string[];
	} {
		const group = this._captureGroups.find((g) => g.id === id);
		if (!group || (worldDx === 0 && worldDy === 0)) {
			return { moved: false, movedStrokeIds: [] };
		}
		this.pushUndoSnapshot();
		const movingStrokes = this.collectStrokesForGroups([group]);
		const { movedStrokeIds } = this.applyTranslation({
			captureItems: [{ id: group.id, origRect: { ...group.rect } }],
			imageItems: [],
			strokeItems: movingStrokes.map((s) => ({
				stroke: s,
				origPoints: s.points,
				origBounds: s.bounds
			})),
			dx: worldDx,
			dy: worldDy
		});
		return { moved: true, movedStrokeIds };
	}

	nudgeImage(
		id: string,
		worldDx: number,
		worldDy: number
	): {
		moved: boolean;
		movedStrokeIds: string[];
		movedCapturesCount: number;
	} {
		const image = this._images.find((img) => img.id === id);
		if (!image || (worldDx === 0 && worldDy === 0)) {
			return { moved: false, movedStrokeIds: [], movedCapturesCount: 0 };
		}
		this.pushUndoSnapshot();
		const attachedCaptures = this.collectCapturesForImages([image]);
		const movingStrokes = this.collectStrokesForGroups(attachedCaptures);
		const { movedStrokeIds } = this.applyTranslation({
			captureItems: attachedCaptures.map((g) => ({ id: g.id, origRect: { ...g.rect } })),
			imageItems: [{ id: image.id, origRect: { ...image.rect } }],
			strokeItems: movingStrokes.map((s) => ({
				stroke: s,
				origPoints: s.points,
				origBounds: s.bounds
			})),
			dx: worldDx,
			dy: worldDy
		});
		return { moved: true, movedStrokeIds, movedCapturesCount: attachedCaptures.length };
	}

	deleteSelection(params: {
		selectedCaptureIds: readonly string[];
		selectedImageSet: ReadonlySet<string>;
	}): DeleteSelectionResult | null {
		const selectedImages = this._images.filter((img) => params.selectedImageSet.has(img.id));
		const attachedCaptures = this.collectCapturesForImages(selectedImages);
		const deletedCaptureIds: Record<string, true> = {};
		for (const id of params.selectedCaptureIds) {
			deletedCaptureIds[id] = true;
		}
		for (const g of attachedCaptures) {
			deletedCaptureIds[g.id] = true;
		}
		const selectedCaptures = this._captureGroups.filter((g) => deletedCaptureIds[g.id]);
		if (selectedCaptures.length === 0 && selectedImages.length === 0) {
			return null;
		}

		this.pushUndoSnapshot();
		const removeStrokes = this.collectStrokesForGroups(selectedCaptures);
		const removedStrokeIds = removeStrokes.map((s) => s.id);
		if (removeStrokes.length > 0) {
			const removeStrokeIds: Record<string, true> = {};
			for (const s of removeStrokes) {
				removeStrokeIds[s.id] = true;
			}
			this.removeStrokesByIds(removeStrokeIds, false);
		}
		this._captureGroups = this._captureGroups.filter((g) => !deletedCaptureIds[g.id]);
		this._images = this._images.filter((img) => !params.selectedImageSet.has(img.id));
		if (removeStrokes.length > 0 || selectedImages.length > 0) {
			this._baseSceneVersion += 1;
		}

		return {
			deletedCaptureIds,
			removedStrokeIds,
			removedImageIds: selectedImages.map((img) => img.id),
			deletedCapturesCount: selectedCaptures.length
		};
	}

	pasteBundle(bundle: CopiedCaptureBundle, targetRect: Rect): PasteBundleResult {
		this.pushUndoSnapshot();
		const pasted = materializePastedBundle(bundle, targetRect);
		for (let i = 0; i < bundle.images.length; i++) {
			const sourceId = bundle.images[i].sourceId;
			const blob = sourceId ? this.imageBlobs[sourceId] : undefined;
			if (blob) {
				this.imageBlobs[pasted.images[i].id] = blob;
			}
		}
		this.appendStrokes(pasted.strokes);
		this._images.push(...pasted.images);
		if (pasted.images.length > 0) {
			this._baseSceneVersion += 1;
		}
		this._captureGroups.push(...pasted.captureGroups);
		return pasted;
	}

	hasCopiedCaptures(): boolean {
		return this.copiedCaptures !== null;
	}

	getCopiedCaptureBounds(): Rect | null {
		if (
			!this.copiedCaptures ||
			(this.copiedCaptures.items.length === 0 && this.copiedCaptures.images.length === 0)
		) {
			return null;
		}
		return this.copiedCaptures.bounds;
	}

	getPlacementObstacleRects(): Rect[] {
		return [...this._images.map((i) => i.rect), ...this._captureGroups.map((g) => g.rect)];
	}

	copySelection(params: {
		selectedImageSet: ReadonlySet<string>;
		selectedCaptureIds: readonly string[];
	}): boolean {
		const bundle = buildCopiedCaptureBundle({
			images: this._images,
			selectedImageIds: params.selectedImageSet,
			captureGroups: this._captureGroups,
			selectedCaptureIds: params.selectedCaptureIds,
			strokes: this._strokes
		});
		if (!bundle) return false;
		const prevCopiedSurfaces: DecodedImageSurface[] = [];
		if (this.copiedCaptures) {
			for (const item of this.copiedCaptures.images) {
				if (item.canvas) prevCopiedSurfaces.push(item.canvas);
			}
		}
		this.copiedCaptures = bundle;
		this.releaseUnreferencedBitmaps(prevCopiedSurfaces);
		if (Object.keys(this.imageBlobs).length > 0) {
			this.evictUnusedImageBlobs();
		}
		return true;
	}

	pasteCopiedCaptures(targetRect: Rect): PasteBundleResult | null {
		if (!this.copiedCaptures || this.getCopiedCaptureBounds() === null) {
			return null;
		}
		return this.pasteBundle(this.copiedCaptures, targetRect);
	}

	placeCanvasImage(canvas: HTMLCanvasElement, rect: Rect, sourceBlob?: Blob): CanvasImage {
		this.pushUndoSnapshot();
		const image: CanvasImage = {
			id: crypto.randomUUID(),
			rect,
			canvas
		};
		if (sourceBlob) {
			this.imageBlobs[image.id] = sourceBlob;
		}
		this.addImage(image);
		return image;
	}

	getAllContentRects(): Rect[] {
		return [
			...this._strokes.map((s) => s.bounds),
			...this._images.map((i) => i.rect),
			...this._captureGroups.map((g) => g.rect)
		];
	}

	getImageBlob = (imageId: string): Blob | undefined => {
		return this.imageBlobs[imageId];
	};

	setImageBlob(imageId: string, blob: Blob): void {
		this.imageBlobs[imageId] = blob;
	}

	hasImageReference(imageId: string): boolean {
		if (this._images.some((img) => img.id === imageId)) return true;
		for (const snap of this.undoStack) {
			if (snap.images.some((img) => img.id === imageId)) return true;
		}
		for (const snap of this.redoStack) {
			if (snap.images.some((img) => img.id === imageId)) return true;
		}
		if (this.copiedCaptures?.images.some((item) => item.sourceId === imageId)) {
			return true;
		}
		return false;
	}

	setImageBlobIfReferenced(imageId: string, blob: Blob): 'live' | 'referenced' | 'none' {
		if (this._images.some((img) => img.id === imageId)) {
			this.imageBlobs[imageId] = blob;
			return 'live';
		}
		if (this.hasImageReference(imageId)) {
			this.imageBlobs[imageId] = blob;
			return 'referenced';
		}
		return 'none';
	}

	evictUnusedImageBlobs(): void {
		const referenced: Record<string, true> = {};
		for (const img of this._images) referenced[img.id] = true;
		for (const snap of this.undoStack) {
			for (const img of snap.images) referenced[img.id] = true;
		}
		for (const snap of this.redoStack) {
			for (const img of snap.images) referenced[img.id] = true;
		}
		if (this.copiedCaptures) {
			for (const item of this.copiedCaptures.images) {
				if (item.sourceId) referenced[item.sourceId] = true;
			}
		}
		for (const id of Object.keys(this.imageBlobs)) {
			if (!referenced[id]) {
				delete this.imageBlobs[id];
			}
		}
	}

	attachDecodedImageSurface(imageId: string, blob: Blob, surface: DecodedImageSurface): boolean {
		if (this.imageBlobs[imageId] !== blob) {
			return false;
		}
		let attached = false;
		let attachedInLive = false;
		for (const img of this._images) {
			if (img.id === imageId && !isImageSurfaceReady(img.canvas)) {
				img.canvas = surface;
				attached = true;
				attachedInLive = true;
			}
		}
		for (const snap of this.undoStack) {
			for (const img of snap.images) {
				if (img.id === imageId && !isImageSurfaceReady(img.canvas)) {
					img.canvas = surface;
					attached = true;
				}
			}
		}
		for (const snap of this.redoStack) {
			for (const img of snap.images) {
				if (img.id === imageId && !isImageSurfaceReady(img.canvas)) {
					img.canvas = surface;
					attached = true;
				}
			}
		}
		if (this.copiedCaptures) {
			for (const item of this.copiedCaptures.images) {
				if (item.sourceId === imageId && !isImageSurfaceReady(item.canvas)) {
					item.canvas = surface;
					attached = true;
				}
			}
		}
		if (attachedInLive) {
			this._images = [...this._images];
			this._baseSceneVersion += 1;
		}
		return attached;
	}

	private collectReferencedSurfaces(): Set<DecodedImageSurface> {
		const referenced = new SvelteSet<DecodedImageSurface>();
		for (const img of this._images) {
			if (img.canvas) referenced.add(img.canvas);
		}
		for (const snap of this.undoStack) {
			for (const img of snap.images) {
				if (img.canvas) referenced.add(img.canvas);
			}
		}
		for (const snap of this.redoStack) {
			for (const img of snap.images) {
				if (img.canvas) referenced.add(img.canvas);
			}
		}
		if (this.copiedCaptures) {
			for (const item of this.copiedCaptures.images) {
				if (item.canvas) referenced.add(item.canvas);
			}
		}
		return referenced;
	}

	private releaseUnreferencedBitmaps(candidates: readonly DecodedImageSurface[]): void {
		if (candidates.length === 0) return;
		const referenced = this.collectReferencedSurfaces();
		const closed = new SvelteSet<DecodedImageSurface>();
		for (const surface of candidates) {
			if (referenced.has(surface) || closed.has(surface)) continue;
			closed.add(surface);
			closeImageSurfaceIfBitmap(surface);
		}
	}

	disposeBitmaps(): void {
		const allSurfaces = this.collectReferencedSurfaces();
		for (const surface of allSurfaces) {
			closeImageSurfaceIfBitmap(surface);
		}
	}

	clearDocument(clearHistory: boolean): { removedStrokeIds: string[]; removedImageIds: string[] } {
		const candidateSurfaces = clearHistory ? Array.from(this.collectReferencedSurfaces()) : [];
		const removedStrokeIds = this.clearStrokes(false);
		const removedImageIds = this._images.map((img) => img.id);
		this._images = [];
		this._baseSceneVersion += 1;
		this._captureGroups = [];
		if (clearHistory) {
			this.undoStack = [];
			this.redoStack = [];
			this.undoCount = 0;
			this.redoCount = 0;
			this.copiedCaptures = null;
			this.releaseUnreferencedBitmaps(candidateSurfaces);
			for (const key of Object.keys(this.imageBlobs)) {
				delete this.imageBlobs[key];
			}
		} else {
			this.evictUnusedImageBlobs();
		}
		return { removedStrokeIds, removedImageIds };
	}
}
