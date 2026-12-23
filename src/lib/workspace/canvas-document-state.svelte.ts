import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import {
	closeImageSurfaceIfBitmap,
	isImageSurfaceReady,
	type DecodedImageSurface
} from '#lib/canvas/export.ts';
import type { Rect, Stroke } from '#lib/canvas/types.ts';
import {
	buildCopiedCaptureBundle,
	collectCapturesForImages as collectCapturesForImagesPure,
	collectStrokesForGroups as collectStrokesForGroupsPure,
	materializePastedBundle
} from './clipboard.ts';
import { composeChainOutput } from './chain-format.ts';
import {
	computeCaptureChains,
	hasDirectLink,
	wouldCreateCycle,
	type CaptureChain
} from './graph.ts';
import {
	createHistorySnapshot as createSnapshotFromState,
	pruneSelectionToSnapshot,
	pushBoundedSnapshot
} from './history.ts';
import {
	type CanvasImage,
	type CaptureGroup,
	type CaptureLink,
	type ChainFormat,
	type CopiedCaptureBundle,
	type HistorySnapshot
} from './types.ts';

export interface EntityDiff {
	changedIds: string[];
	removedIds: string[];
}

export interface RestoreSnapshotResult {
	snapshot: HistorySnapshot;
	strokeDiff: EntityDiff;
	imageDiff: EntityDiff;
	prunedSelection: {
		selectedCaptureIds: string[];
		selectedImageIds: string[];
		selectedLinkId: string | null;
	};
}

export interface DeleteSelectionResult {
	deletedCaptureIds: Record<string, true>;
	removedStrokeIds: string[];
	removedImageIds: string[];
	deletedCapturesCount: number;
	linksChanged: boolean;
}

export interface PasteBundleResult {
	strokes: Stroke[];
	images: CanvasImage[];
	captureGroups: CaptureGroup[];
	links: CaptureLink[];
}

export function diffStrokes(
	prevStrokes: readonly Stroke[],
	nextStrokes: readonly Stroke[]
): EntityDiff {
	const prevById: Record<string, Stroke | undefined> = {};
	for (const stroke of prevStrokes) {
		prevById[stroke.id] = stroke;
	}
	const nextIds: Record<string, true> = {};
	const changedIds: string[] = [];
	for (const stroke of nextStrokes) {
		nextIds[stroke.id] = true;
		const prev = prevById[stroke.id];
		if (
			!prev ||
			prev.bounds.x !== stroke.bounds.x ||
			prev.bounds.y !== stroke.bounds.y ||
			prev.bounds.width !== stroke.bounds.width ||
			prev.bounds.height !== stroke.bounds.height ||
			prev.points.length !== stroke.points.length ||
			prev.color !== stroke.color ||
			prev.baseWidth !== stroke.baseWidth
		) {
			changedIds.push(stroke.id);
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
	images = $state<CanvasImage[]>([]);
	captureGroups = $state<CaptureGroup[]>([]);
	links = $state<CaptureLink[]>([]);

	private frozenChains = $state<CaptureChain[] | null>(null);

	// Plain non-reactive array for 60fps pointer drawing without Svelte proxy overhead
	private _strokes: Stroke[] = [];
	private undoStack: HistorySnapshot[] = [];
	private redoStack: HistorySnapshot[] = [];
	private copiedCaptures: CopiedCaptureBundle | null = null;
	private readonly imageBlobs: Record<string, Blob | undefined> = {};
	baseSceneVersion = 0;

	readonly captureById = $derived(new SvelteMap(this.captureGroups.map((g) => [g.id, g])));
	readonly chains = $derived.by<CaptureChain[]>(() => {
		if (this.frozenChains !== null) {
			return this.frozenChains;
		}
		return computeCaptureChains(this.captureGroups, this.links);
	});
	readonly hasContent = $derived(
		this.strokeCount > 0 || this.captureGroups.length > 0 || this.images.length > 0
	);

	get strokes(): Stroke[] {
		return this._strokes;
	}

	setStrokes(nextStrokes: Stroke[], bumpScene = true): void {
		this._strokes = nextStrokes;
		this.strokeCount = nextStrokes.length;
		if (bumpScene) {
			this.baseSceneVersion += 1;
		}
	}

	addStroke(stroke: Stroke): void {
		this._strokes.push(stroke);
		this.strokeCount = this._strokes.length;
	}

	appendStrokes(strokes: readonly Stroke[]): void {
		if (strokes.length === 0) return;
		this._strokes.push(...strokes);
		this.strokeCount = this._strokes.length;
	}

	removeStrokesByIds(ids: Readonly<Record<string, true>>, bumpScene = true): void {
		const prevLen = this._strokes.length;
		this._strokes = this._strokes.filter((s) => !ids[s.id]);
		this.strokeCount = this._strokes.length;
		if (bumpScene && this._strokes.length !== prevLen) {
			this.baseSceneVersion += 1;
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
			this.baseSceneVersion += 1;
		}
	}

	clearStrokes(bumpScene = true): string[] {
		const removedIds = this._strokes.map((s) => s.id);
		this._strokes = [];
		this.strokeCount = 0;
		if (bumpScene && removedIds.length > 0) {
			this.baseSceneVersion += 1;
		}
		return removedIds;
	}

	bumpBaseSceneVersion(): void {
		this.baseSceneVersion += 1;
	}

	freezeChains(): void {
		this.frozenChains = this.chains;
	}

	unfreezeChains(): void {
		this.frozenChains = null;
	}

	createSnapshot(): HistorySnapshot {
		return createSnapshotFromState({
			strokes: this._strokes,
			images: this.images,
			captureGroups: this.captureGroups,
			links: this.links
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
		selectedLinkId: string | null;
	}): RestoreSnapshotResult | null {
		const previous = this.undoStack.pop();
		if (!previous) return null;
		pushBoundedSnapshot(this.redoStack, this.createSnapshot());
		return this.restoreSnapshot(previous, selection);
	}

	redo(selection: {
		selectedCaptureIds: readonly string[];
		selectedImageIds: readonly string[];
		selectedLinkId: string | null;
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
			selectedLinkId: string | null;
		}
	): RestoreSnapshotResult {
		const strokeDiff = diffStrokes(this._strokes, snapshot.strokes);
		const imageDiff = diffImages(this.images, snapshot.images);

		this.setStrokes(snapshot.strokes, false);
		this.images = snapshot.images;
		this.baseSceneVersion += 1;
		this.captureGroups = snapshot.captureGroups;
		this.links = snapshot.links;

		const prunedSelection = pruneSelectionToSnapshot(
			snapshot,
			selection.selectedCaptureIds,
			selection.selectedImageIds,
			selection.selectedLinkId
		);

		this.undoCount = this.undoStack.length;
		this.redoCount = this.redoStack.length;

		return {
			snapshot,
			strokeDiff,
			imageDiff,
			prunedSelection
		};
	}

	applyRestoredState(state: {
		strokes: Stroke[];
		images: CanvasImage[];
		imageBlobs?: ReadonlyMap<string, Blob>;
		captureGroups: CaptureGroup[];
		links: CaptureLink[];
	}): void {
		this.setStrokes(state.strokes, false);
		this.images = state.images;
		for (const key of Object.keys(this.imageBlobs)) {
			delete this.imageBlobs[key];
		}
		if (state.imageBlobs) {
			for (const [id, blob] of state.imageBlobs) {
				this.imageBlobs[id] = blob;
			}
		}
		this.baseSceneVersion += 1;
		this.captureGroups = state.captureGroups;
		this.links = state.links.map((l) => ({ ...l }));
	}

	addImage(image: CanvasImage): void {
		this.images.push(image);
		this.baseSceneVersion += 1;
	}

	addCaptureGroup(group: CaptureGroup): CaptureGroup {
		this.captureGroups.push(group);
		return this.captureGroups[this.captureGroups.length - 1];
	}

	updateCaptureLatex(id: string, latex: string): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.latex = latex;
		return true;
	}

	updateCaptureComment(id: string, comment: string): boolean {
		const group = this.captureById.get(id);
		if (!group) return false;
		group.comment = comment;
		return true;
	}

	canCreateLink(fromId: string, toId: string): boolean {
		if (fromId === toId) return false;
		if (hasDirectLink(this.links, fromId, toId)) return false;
		return !wouldCreateCycle(this.links, fromId, toId);
	}

	createLink(fromId: string, toId: string, label = ''): CaptureChain | null {
		if (!this.canCreateLink(fromId, toId)) return null;
		this.pushUndoSnapshot();
		this.links.push({
			id: crypto.randomUUID(),
			fromId,
			toId,
			label
		});
		const nextChains = computeCaptureChains(this.captureGroups, this.links);
		return (
			nextChains.find(
				(chain) => chain.nodeIndexById.has(fromId) && chain.nodeIndexById.has(toId)
			) ?? null
		);
	}

	deleteLink(linkId: string): boolean {
		if (!this.links.some((l) => l.id === linkId)) return false;
		this.pushUndoSnapshot();
		this.links = this.links.filter((l) => l.id !== linkId);
		return true;
	}

	unlinkCapture(captureId: string): boolean {
		if (!this.links.some((l) => l.fromId === captureId || l.toId === captureId)) return false;
		this.pushUndoSnapshot();
		this.links = this.links.filter((l) => l.fromId !== captureId && l.toId !== captureId);
		return true;
	}

	deleteCaptureGroup(id: string): { deleted: boolean; linksChanged: boolean } {
		if (!this.captureById.has(id)) return { deleted: false, linksChanged: false };
		this.pushUndoSnapshot();
		const prevLinkCount = this.links.length;
		this.captureGroups = this.captureGroups.filter((g) => g.id !== id);
		this.links = this.links.filter((l) => l.fromId !== id && l.toId !== id);
		return { deleted: true, linksChanged: this.links.length !== prevLinkCount };
	}

	collectCapturesForImages(images: readonly CanvasImage[]): CaptureGroup[] {
		return collectCapturesForImagesPure(images, this.captureGroups);
	}

	collectStrokesForGroups(groups: readonly CaptureGroup[]): Stroke[] {
		return collectStrokesForGroupsPure(groups, this._strokes);
	}

	nudgeCapture(
		id: string,
		worldDx: number,
		worldDy: number
	): {
		moved: boolean;
		movedStrokeIds: string[];
	} {
		const group = this.captureGroups.find((g) => g.id === id);
		if (!group || (worldDx === 0 && worldDy === 0)) {
			return { moved: false, movedStrokeIds: [] };
		}
		this.pushUndoSnapshot();
		const movingStrokes = this.collectStrokesForGroups([group]);
		group.rect = {
			x: group.rect.x + worldDx,
			y: group.rect.y + worldDy,
			width: group.rect.width,
			height: group.rect.height
		};
		const replacements: Record<string, Stroke | undefined> = {};
		const movedStrokeIds: string[] = [];
		for (const stroke of movingStrokes) {
			movedStrokeIds.push(stroke.id);
			replacements[stroke.id] = {
				...stroke,
				points: stroke.points.map((p) => ({
					x: p.x + worldDx,
					y: p.y + worldDy,
					pressure: p.pressure
				})),
				bounds: {
					x: stroke.bounds.x + worldDx,
					y: stroke.bounds.y + worldDy,
					width: stroke.bounds.width,
					height: stroke.bounds.height
				}
			};
		}
		if (movedStrokeIds.length > 0) {
			this.replaceStrokesById(replacements);
		}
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
		const image = this.images.find((img) => img.id === id);
		if (!image || (worldDx === 0 && worldDy === 0)) {
			return { moved: false, movedStrokeIds: [], movedCapturesCount: 0 };
		}
		this.pushUndoSnapshot();
		const attachedCaptures = this.collectCapturesForImages([image]);
		const movingStrokes = this.collectStrokesForGroups(attachedCaptures);
		image.rect = {
			x: image.rect.x + worldDx,
			y: image.rect.y + worldDy,
			width: image.rect.width,
			height: image.rect.height
		};
		for (const group of attachedCaptures) {
			group.rect = {
				x: group.rect.x + worldDx,
				y: group.rect.y + worldDy,
				width: group.rect.width,
				height: group.rect.height
			};
		}
		const replacements: Record<string, Stroke | undefined> = {};
		const movedStrokeIds: string[] = [];
		for (const stroke of movingStrokes) {
			movedStrokeIds.push(stroke.id);
			replacements[stroke.id] = {
				...stroke,
				points: stroke.points.map((p) => ({
					x: p.x + worldDx,
					y: p.y + worldDy,
					pressure: p.pressure
				})),
				bounds: {
					x: stroke.bounds.x + worldDx,
					y: stroke.bounds.y + worldDy,
					width: stroke.bounds.width,
					height: stroke.bounds.height
				}
			};
		}
		if (movedStrokeIds.length > 0) {
			this.replaceStrokesById(replacements);
		} else {
			this.baseSceneVersion += 1;
		}
		return { moved: true, movedStrokeIds, movedCapturesCount: attachedCaptures.length };
	}

	deleteSelection(params: {
		selectedCaptureIds: readonly string[];
		selectedImageSet: ReadonlySet<string>;
		selectedLinkId: string | null;
	}): DeleteSelectionResult | null {
		const selectedImages = this.images.filter((img) => params.selectedImageSet.has(img.id));
		const attachedCaptures = this.collectCapturesForImages(selectedImages);
		const deletedCaptureIds: Record<string, true> = {};
		for (const id of params.selectedCaptureIds) {
			deletedCaptureIds[id] = true;
		}
		for (const g of attachedCaptures) {
			deletedCaptureIds[g.id] = true;
		}
		const selectedCaptures = this.captureGroups.filter((g) => deletedCaptureIds[g.id]);
		if (selectedCaptures.length === 0 && selectedImages.length === 0 && !params.selectedLinkId) {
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
		const prevLinkCount = this.links.length;
		this.captureGroups = this.captureGroups.filter((g) => !deletedCaptureIds[g.id]);
		this.links = this.links.filter(
			(l) =>
				l.id !== params.selectedLinkId && !deletedCaptureIds[l.fromId] && !deletedCaptureIds[l.toId]
		);
		this.images = this.images.filter((img) => !params.selectedImageSet.has(img.id));
		if (removeStrokes.length > 0 || selectedImages.length > 0) {
			this.baseSceneVersion += 1;
		}

		return {
			deletedCaptureIds,
			removedStrokeIds,
			removedImageIds: selectedImages.map((img) => img.id),
			deletedCapturesCount: selectedCaptures.length,
			linksChanged: this.links.length !== prevLinkCount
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
		this.images.push(...pasted.images);
		if (pasted.images.length > 0) {
			this.baseSceneVersion += 1;
		}
		this.captureGroups.push(...pasted.captureGroups);
		this.links.push(...pasted.links);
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
		return [...this.images.map((i) => i.rect), ...this.captureGroups.map((g) => g.rect)];
	}

	copySelection(params: {
		selectedImageSet: ReadonlySet<string>;
		selectedCaptureIds: readonly string[];
	}): boolean {
		const bundle = buildCopiedCaptureBundle({
			images: this.images,
			selectedImageIds: params.selectedImageSet,
			captureGroups: this.captureGroups,
			selectedCaptureIds: params.selectedCaptureIds,
			strokes: this._strokes,
			links: this.links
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
			...this.images.map((i) => i.rect),
			...this.captureGroups.map((g) => g.rect)
		];
	}

	getEligibleLinkTargets(fromId: string): CaptureGroup[] {
		return this.captureGroups.filter((g) => this.canCreateLink(fromId, g.id));
	}

	composeChainText(chain: CaptureChain, format: ChainFormat): string {
		const nodes = chain.orderedIds
			.map((id) => this.captureById.get(id))
			.filter((g): g is CaptureGroup => Boolean(g))
			.map((g) => ({ latex: g.latex, comment: g.comment }));
		return composeChainOutput(nodes, format);
	}

	getImageBlob = (imageId: string): Blob | undefined => {
		return this.imageBlobs[imageId];
	};

	setImageBlob(imageId: string, blob: Blob): void {
		this.imageBlobs[imageId] = blob;
	}

	hasImageReference(imageId: string): boolean {
		if (this.images.some((img) => img.id === imageId)) return true;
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
		if (this.images.some((img) => img.id === imageId)) {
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
		for (const img of this.images) referenced[img.id] = true;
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
		for (const img of this.images) {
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
			this.images = [...this.images];
			this.baseSceneVersion += 1;
		}
		return attached;
	}

	private collectReferencedSurfaces(): Set<DecodedImageSurface> {
		const referenced = new SvelteSet<DecodedImageSurface>();
		for (const img of this.images) {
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
		const removedImageIds = this.images.map((img) => img.id);
		this.images = [];
		this.baseSceneVersion += 1;
		this.captureGroups = [];
		this.links = [];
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
