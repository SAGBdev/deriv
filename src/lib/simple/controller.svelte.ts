import { formatForLlm } from '#lib/latex/format.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import type { ImageDimensions } from './image.ts';
import type { NormalizedRect, SimpleCopyMode, SimpleTurn, StagedImage } from './types.ts';

export type NotificationTone = 'status' | 'error';

export interface SimpleOcrControllerDeps {
	recognizeWithModel: (
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	) => Promise<OcrResult>;
	getModelLabel: (override: OcrModelSelection | null) => string;
	prepareImage?: (
		blob: Blob,
		crop: NormalizedRect | null,
		knownDimensions?: ImageDimensions
	) => Promise<{ input: OcrInput; wasCropped: boolean }>;
	createObjectUrl?: (blob: Blob) => string;
	revokeObjectUrl?: (url: string) => void;
	writeClipboard?: (text: string) => Promise<void>;
	createId?: () => string;
	notify?: (message: string, tone?: NotificationTone) => void;
}

const COPY_FEEDBACK_MS = 1600;

interface ResolvedControllerDeps {
	recognizeWithModel: SimpleOcrControllerDeps['recognizeWithModel'];
	getModelLabel: SimpleOcrControllerDeps['getModelLabel'];
	prepareImage: NonNullable<SimpleOcrControllerDeps['prepareImage']>;
	createObjectUrl: NonNullable<SimpleOcrControllerDeps['createObjectUrl']>;
	revokeObjectUrl: NonNullable<SimpleOcrControllerDeps['revokeObjectUrl']>;
	writeClipboard: NonNullable<SimpleOcrControllerDeps['writeClipboard']>;
	createId: NonNullable<SimpleOcrControllerDeps['createId']>;
	notify?: SimpleOcrControllerDeps['notify'];
}

export class SimpleOcrController {
	turns = $state<SimpleTurn[]>([]);
	staged = $state<StagedImage | null>(null);
	isSubmitting = $state(false);

	private readonly deps: ResolvedControllerDeps;
	private readonly abortControllers: Record<string, AbortController | undefined> = {};
	private readonly copyTimers: Record<string, ReturnType<typeof setTimeout> | undefined> = {};
	private stageSeq = 0;
	private disposed = false;

	constructor(deps: SimpleOcrControllerDeps) {
		this.deps = {
			recognizeWithModel: deps.recognizeWithModel,
			getModelLabel: deps.getModelLabel,
			prepareImage:
				deps.prepareImage ??
				(async (blob, crop, knownDimensions) => {
					const { cropAndResizeForOcr } = await (!import.meta.env.SSR
						? import('./image.ts')
						: Promise.reject(new Error('cropAndResizeForOcr is client-only')));
					return cropAndResizeForOcr(blob, crop, undefined, knownDimensions);
				}),
			createObjectUrl: deps.createObjectUrl ?? ((blob) => URL.createObjectURL(blob)),
			revokeObjectUrl: deps.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url)),
			writeClipboard:
				deps.writeClipboard ??
				(async (text) => {
					await navigator.clipboard.writeText(text);
				}),
			createId: deps.createId ?? (() => crypto.randomUUID()),
			notify: deps.notify
		};
	}

	private showToast(message: string, tone: NotificationTone = 'status'): void {
		this.deps.notify?.(message, tone);
	}

	stageBlob = (blob: Blob): void => {
		this.cancelStaged();
		this.stageSeq += 1;
		try {
			const objectUrl = this.deps.createObjectUrl(blob);
			this.staged = {
				blob,
				objectUrl,
				width: 0,
				height: 0
			};
		} catch {
			this.showToast('Could not read that image', 'error');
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
		this.showToast('Could not read that image', 'error');
	};

	cancelStaged = (): void => {
		this.stageSeq += 1;
		if (this.staged) {
			this.deps.revokeObjectUrl(this.staged.objectUrl);
			this.staged = null;
		}
	};

	confirmStaged = async (
		crop: NormalizedRect | null,
		modelOverride: OcrModelSelection | null
	): Promise<SimpleTurn | null> => {
		const current = this.staged;
		if (!current || this.isSubmitting || this.disposed) return null;

		const seq = this.stageSeq;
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
			if (this.disposed || this.staged !== current || this.stageSeq !== seq) {
				return null;
			}
			this.deps.revokeObjectUrl(current.objectUrl);
			this.staged = null;

			const imageUrl = this.deps.createObjectUrl(input.blob);
			const turn: SimpleTurn = {
				id: this.deps.createId(),
				imageUrl,
				input,
				wasCropped,
				modelOverride: modelOverride ? { ...modelOverride } : null,
				modelLabel: this.deps.getModelLabel(modelOverride),
				status: 'running',
				progress: { status: 'recognizing', message: 'Starting recognition…' },
				latex: '',
				durationMs: null,
				error: null,
				copiedMode: null
			};

			this.turns.push(turn);
			const reactiveTurn = this.turns[this.turns.length - 1];
			void this.runTurnOcr(reactiveTurn.id);
			return reactiveTurn;
		} catch (err: unknown) {
			if (!this.disposed) {
				const msg = err instanceof Error ? err.message : 'Failed to prepare image';
				this.showToast(msg, 'error');
			}
			return null;
		} finally {
			this.isSubmitting = false;
		}
	};

	private async runTurnOcr(turnId: string): Promise<void> {
		const existing = this.abortControllers[turnId];
		if (existing) {
			existing.abort();
			delete this.abortControllers[turnId];
		}

		const turn = this.turns.find((t) => t.id === turnId);
		if (!turn) return;

		const ac = new AbortController();
		this.abortControllers[turnId] = ac;

		turn.status = 'running';
		turn.error = null;
		turn.durationMs = null;
		turn.progress = { status: 'recognizing', message: `Running ${turn.modelLabel}…` };

		try {
			const result = await this.deps.recognizeWithModel(turn.input, turn.modelOverride, {
				signal: ac.signal,
				onProgress: (progress) => {
					if (this.abortControllers[turnId] !== ac) return;
					const currentTurn = this.turns.find((t) => t.id === turnId);
					if (currentTurn) {
						currentTurn.progress = progress;
					}
				}
			});

			if (this.abortControllers[turnId] !== ac || ac.signal.aborted) return;

			const currentTurn = this.turns.find((t) => t.id === turnId);
			if (!currentTurn) return;
			currentTurn.status = 'done';
			currentTurn.latex = result.latex;
			currentTurn.durationMs = result.durationMs;
			currentTurn.progress = null;
			currentTurn.error = null;
		} catch (err: unknown) {
			if (this.abortControllers[turnId] !== ac) return;
			const currentTurn = this.turns.find((t) => t.id === turnId);
			if (!currentTurn) return;

			if (ac.signal.aborted) {
				currentTurn.status = 'cancelled';
				currentTurn.progress = null;
				currentTurn.error = null;
			} else if (err instanceof DOMException && err.name === 'AbortError') {
				currentTurn.status = 'error';
				currentTurn.progress = null;
				currentTurn.error = 'OCR was interrupted. Rerun to try again.';
			} else {
				currentTurn.status = 'error';
				currentTurn.progress = null;
				currentTurn.error = err instanceof Error ? err.message : 'Recognition failed';
			}
		} finally {
			if (this.abortControllers[turnId] === ac) {
				delete this.abortControllers[turnId];
			}
		}
	}

	cancelTurn = (turnId: string): void => {
		const ac = this.abortControllers[turnId];
		if (ac) {
			ac.abort();
			delete this.abortControllers[turnId];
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
			const prevTimer = this.copyTimers[turnId];
			if (prevTimer !== undefined) clearTimeout(prevTimer);
			const timer = setTimeout(() => {
				const t = this.turns.find((item) => item.id === turnId);
				if (t && t.copiedMode === mode) {
					t.copiedMode = null;
				}
				delete this.copyTimers[turnId];
			}, COPY_FEEDBACK_MS);
			this.copyTimers[turnId] = timer;
			this.showToast(mode === 'llm' ? 'Copied $$…$$ to clipboard' : 'Copied raw LaTeX', 'status');
			return true;
		} catch {
			this.showToast('Clipboard access blocked', 'error');
			return false;
		}
	};

	deleteTurn = (turnId: string): void => {
		const ac = this.abortControllers[turnId];
		if (ac) {
			ac.abort();
			delete this.abortControllers[turnId];
		}
		const copyTimer = this.copyTimers[turnId];
		if (copyTimer !== undefined) {
			clearTimeout(copyTimer);
			delete this.copyTimers[turnId];
		}
		const idx = this.turns.findIndex((t) => t.id === turnId);
		if (idx === -1) return;
		const [removed] = this.turns.splice(idx, 1);
		this.deps.revokeObjectUrl(removed.imageUrl);
	};

	clear = (): void => {
		for (const id of Object.keys(this.abortControllers)) {
			this.abortControllers[id]?.abort();
			delete this.abortControllers[id];
		}

		for (const id of Object.keys(this.copyTimers)) {
			const timer = this.copyTimers[id];
			if (timer !== undefined) clearTimeout(timer);
			delete this.copyTimers[id];
		}

		for (const turn of this.turns) {
			this.deps.revokeObjectUrl(turn.imageUrl);
		}
		this.turns = [];
	};

	dispose = (): void => {
		this.disposed = true;
		this.cancelStaged();
		this.clear();
	};
}
