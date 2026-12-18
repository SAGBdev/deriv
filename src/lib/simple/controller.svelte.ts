import { SvelteMap } from 'svelte/reactivity';
import { formatForLlm } from '#lib/ocr/latex.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import { cropAndResizeForOcr, type ImageDimensions } from './image.ts';
import type { NormalizedRect, SimpleCopyMode, SimpleTurn, StagedImage } from './types.ts';

export interface SimpleOcrControllerDeps {
	recognizeWithModel: (
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	) => Promise<OcrResult>;
	getModelLabel: (override: OcrModelSelection | null) => string;
	decodeMetadata?: (blob: Blob) => Promise<ImageDimensions>;
	prepareImage?: (
		blob: Blob,
		crop: NormalizedRect | null,
		knownDimensions?: ImageDimensions
	) => Promise<{ input: OcrInput; wasCropped: boolean }>;
	createObjectUrl?: (blob: Blob) => string;
	revokeObjectUrl?: (url: string) => void;
	writeClipboard?: (text: string) => Promise<void>;
	createId?: () => string;
}

const COPY_FEEDBACK_MS = 1600;
const TOAST_DURATION_MS = 2400;

interface ResolvedControllerDeps {
	recognizeWithModel: SimpleOcrControllerDeps['recognizeWithModel'];
	getModelLabel: SimpleOcrControllerDeps['getModelLabel'];
	decodeMetadata?: SimpleOcrControllerDeps['decodeMetadata'];
	prepareImage: NonNullable<SimpleOcrControllerDeps['prepareImage']>;
	createObjectUrl: NonNullable<SimpleOcrControllerDeps['createObjectUrl']>;
	revokeObjectUrl: NonNullable<SimpleOcrControllerDeps['revokeObjectUrl']>;
	writeClipboard: NonNullable<SimpleOcrControllerDeps['writeClipboard']>;
	createId: NonNullable<SimpleOcrControllerDeps['createId']>;
}

export class SimpleOcrController {
	turns = $state<SimpleTurn[]>([]);
	staged = $state<StagedImage | null>(null);
	isStaging = $state(false);
	isSubmitting = $state(false);
	toastMessage = $state<string | null>(null);

	private readonly deps: ResolvedControllerDeps;
	private readonly abortControllers = new SvelteMap<string, AbortController>();
	private readonly copyTimers = new SvelteMap<string, ReturnType<typeof setTimeout>>();
	private toastTimer: ReturnType<typeof setTimeout> | null = null;
	private stageSeq = 0;

	constructor(deps: SimpleOcrControllerDeps) {
		this.deps = {
			recognizeWithModel: deps.recognizeWithModel,
			getModelLabel: deps.getModelLabel,
			decodeMetadata: deps.decodeMetadata,
			prepareImage:
				deps.prepareImage ??
				((blob, crop, knownDimensions) =>
					cropAndResizeForOcr(blob, crop, undefined, knownDimensions)),
			createObjectUrl: deps.createObjectUrl ?? ((blob) => URL.createObjectURL(blob)),
			revokeObjectUrl: deps.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url)),
			writeClipboard:
				deps.writeClipboard ??
				(async (text) => {
					await navigator.clipboard.writeText(text);
				}),
			createId: deps.createId ?? (() => crypto.randomUUID())
		};
	}

	private showToast(message: string): void {
		this.toastMessage = message;
		if (this.toastTimer !== null) {
			clearTimeout(this.toastTimer);
		}
		this.toastTimer = setTimeout(() => {
			if (this.toastMessage === message) {
				this.toastMessage = null;
			}
			this.toastTimer = null;
		}, TOAST_DURATION_MS);
	}

	stageBlob = async (blob: Blob, name?: string): Promise<void> => {
		this.cancelStaged();
		const seq = ++this.stageSeq;
		this.isStaging = true;

		try {
			let width = 0;
			let height = 0;
			if (this.deps.decodeMetadata) {
				const dims = await this.deps.decodeMetadata(blob);
				if (seq !== this.stageSeq) return;
				width = dims.width;
				height = dims.height;
			}
			const objectUrl = this.deps.createObjectUrl(blob);
			this.staged = {
				blob,
				objectUrl,
				width,
				height,
				name
			};
		} catch {
			if (seq === this.stageSeq) {
				this.showToast('Could not read that image');
			}
		} finally {
			if (seq === this.stageSeq) {
				this.isStaging = false;
			}
		}
	};

	setStagedDimensions = (width: number, height: number): void => {
		if (!this.staged || width <= 0 || height <= 0) return;
		this.staged.width = width;
		this.staged.height = height;
	};

	failStagedImage = (): void => {
		if (!this.staged) return;
		this.cancelStaged();
		this.showToast('Could not read that image');
	};

	cancelStaged = (): void => {
		this.stageSeq += 1;
		if (this.staged) {
			this.deps.revokeObjectUrl(this.staged.objectUrl);
			this.staged = null;
		}
		this.isStaging = false;
	};

	confirmStaged = async (
		crop: NormalizedRect | null,
		modelOverride: OcrModelSelection | null
	): Promise<SimpleTurn | null> => {
		const current = this.staged;
		if (!current || this.isSubmitting) return null;

		this.isSubmitting = true;
		try {
			const knownDimensions =
				current.width > 0 && current.height > 0
					? { width: current.width, height: current.height }
					: undefined;
			const { input, wasCropped } = await this.deps.prepareImage(
				current.blob,
				crop,
				knownDimensions
			);
			this.deps.revokeObjectUrl(current.objectUrl);
			this.staged = null;

			const imageUrl = this.deps.createObjectUrl(input.blob);
			const turn: SimpleTurn = {
				id: this.deps.createId(),
				createdAt: Date.now(),
				imageUrl,
				input,
				wasCropped,
				modelOverride: modelOverride ? { ...modelOverride } : null,
				modelLabel: this.deps.getModelLabel(modelOverride),
				status: 'running',
				progress: { status: 'recognizing', message: 'Starting recognition…' },
				latex: '',
				durationMs: null,
				note: null,
				error: null,
				copiedMode: null
			};

			this.turns.push(turn);
			const reactiveTurn = this.turns[this.turns.length - 1];
			void this.runTurnOcr(reactiveTurn.id);
			return reactiveTurn;
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : 'Failed to prepare image';
			this.showToast(msg);
			return null;
		} finally {
			this.isSubmitting = false;
		}
	};

	private async runTurnOcr(turnId: string): Promise<void> {
		const existing = this.abortControllers.get(turnId);
		if (existing) {
			existing.abort();
			this.abortControllers.delete(turnId);
		}

		const turn = this.turns.find((t) => t.id === turnId);
		if (!turn) return;

		const ac = new AbortController();
		this.abortControllers.set(turnId, ac);

		turn.status = 'running';
		turn.error = null;
		turn.durationMs = null;
		turn.progress = { status: 'recognizing', message: `Running ${turn.modelLabel}…` };

		try {
			const result = await this.deps.recognizeWithModel(turn.input, turn.modelOverride, {
				signal: ac.signal,
				onProgress: (progress) => {
					if (this.abortControllers.get(turnId) !== ac) return;
					const currentTurn = this.turns.find((t) => t.id === turnId);
					if (currentTurn) {
						currentTurn.progress = progress;
					}
				}
			});

			if (this.abortControllers.get(turnId) !== ac || ac.signal.aborted) return;

			const currentTurn = this.turns.find((t) => t.id === turnId);
			if (!currentTurn) return;
			currentTurn.status = 'done';
			currentTurn.latex = result.latex;
			currentTurn.durationMs = result.durationMs;
			currentTurn.note = result.note ?? null;
			currentTurn.progress = null;
			currentTurn.error = null;
		} catch (err: unknown) {
			if (this.abortControllers.get(turnId) !== ac) return;
			const currentTurn = this.turns.find((t) => t.id === turnId);
			if (!currentTurn) return;

			if (ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
				currentTurn.status = 'cancelled';
				currentTurn.progress = null;
				currentTurn.error = null;
			} else {
				currentTurn.status = 'error';
				currentTurn.progress = null;
				currentTurn.error = err instanceof Error ? err.message : 'Recognition failed';
			}
		} finally {
			if (this.abortControllers.get(turnId) === ac) {
				this.abortControllers.delete(turnId);
			}
		}
	}

	cancelTurn = (turnId: string): void => {
		const ac = this.abortControllers.get(turnId);
		if (ac) {
			ac.abort();
			this.abortControllers.delete(turnId);
		}
		const turn = this.turns.find((t) => t.id === turnId);
		if (turn && turn.status === 'running') {
			turn.status = 'cancelled';
			turn.progress = null;
		}
	};

	rerunTurn = (turnId: string, modelOverride?: OcrModelSelection | null): void => {
		const turn = this.turns.find((t) => t.id === turnId);
		if (!turn) return;
		if (modelOverride !== undefined) {
			turn.modelOverride = modelOverride ? { ...modelOverride } : null;
			turn.modelLabel = this.deps.getModelLabel(turn.modelOverride);
		}
		void this.runTurnOcr(turnId);
	};

	updateLatex = (turnId: string, latex: string): void => {
		const turn = this.turns.find((t) => t.id === turnId);
		if (!turn) return;
		turn.latex = latex;
	};

	copyTurn = async (turnId: string, mode: SimpleCopyMode): Promise<boolean> => {
		const turn = this.turns.find((t) => t.id === turnId);
		if (!turn || !turn.latex.trim()) return false;

		const text = mode === 'llm' ? formatForLlm(turn.latex) : turn.latex;
		try {
			await this.deps.writeClipboard(text);
			turn.copiedMode = mode;
			const prevTimer = this.copyTimers.get(turnId);
			if (prevTimer !== undefined) clearTimeout(prevTimer);
			const timer = setTimeout(() => {
				const t = this.turns.find((item) => item.id === turnId);
				if (t && t.copiedMode === mode) {
					t.copiedMode = null;
				}
				this.copyTimers.delete(turnId);
			}, COPY_FEEDBACK_MS);
			this.copyTimers.set(turnId, timer);
			this.showToast(mode === 'llm' ? 'Copied $$…$$ to clipboard' : 'Copied raw LaTeX');
			return true;
		} catch {
			this.showToast('Clipboard access blocked');
			return false;
		}
	};

	deleteTurn = (turnId: string): void => {
		const ac = this.abortControllers.get(turnId);
		if (ac) {
			ac.abort();
			this.abortControllers.delete(turnId);
		}
		const copyTimer = this.copyTimers.get(turnId);
		if (copyTimer !== undefined) {
			clearTimeout(copyTimer);
			this.copyTimers.delete(turnId);
		}
		const idx = this.turns.findIndex((t) => t.id === turnId);
		if (idx === -1) return;
		const [removed] = this.turns.splice(idx, 1);
		this.deps.revokeObjectUrl(removed.imageUrl);
	};

	clear = (): void => {
		for (const ac of this.abortControllers.values()) {
			ac.abort();
		}
		this.abortControllers.clear();

		for (const timer of this.copyTimers.values()) {
			clearTimeout(timer);
		}
		this.copyTimers.clear();

		for (const turn of this.turns) {
			this.deps.revokeObjectUrl(turn.imageUrl);
		}
		this.turns = [];
	};

	dispose = (): void => {
		this.cancelStaged();
		this.clear();
		if (this.toastTimer !== null) {
			clearTimeout(this.toastTimer);
			this.toastTimer = null;
		}
	};
}
