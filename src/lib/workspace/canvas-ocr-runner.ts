import { exportRegionToPng } from '#lib/canvas/export.ts';
import type { ExportOptions, Rect, Stroke } from '#lib/canvas/types.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrProgress,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import type { CanvasImage, CaptureGroup } from './types.ts';

export type ExportRegionFn = (
	strokes: readonly Stroke[],
	rect: Rect,
	options: ExportOptions,
	images: readonly CanvasImage[]
) => Promise<OcrInput>;

export interface CanvasOcrRunnerDependencies {
	recognizeWithModel: (
		input: OcrInput,
		override: OcrModelSelection | null,
		options?: OcrRecognizeOptions
	) => Promise<OcrResult>;
	getModelLabel: (override: OcrModelSelection | null) => string;
	getStrokes: () => readonly Stroke[];
	getImages: () => readonly CanvasImage[];
	startCaptureOcr: (id: string, modelLabel: string) => CaptureGroup | undefined;
	setCaptureOcrProgress: (id: string, progress: OcrProgress | null) => boolean;
	completeCaptureOcr: (id: string, result: { latex: string; note?: string | null }) => boolean;
	failCaptureOcr: (id: string, errorMessage: string) => boolean;
	setCaptureModelOverride: (id: string, override: OcrModelSelection | null) => boolean;
	onCaptureSettled: (captureId: string) => void;
	onPersistCaptures: () => void;
	exportRegion?: ExportRegionFn;
}

export class CanvasOcrRunner {
	private captureAbortControllers: Record<string, AbortController | undefined> = {};
	private readonly deps: CanvasOcrRunnerDependencies;
	private readonly exportRegion: ExportRegionFn;

	constructor(deps: CanvasOcrRunnerDependencies) {
		this.deps = deps;
		this.exportRegion = deps.exportRegion ?? exportRegionToPng;
	}

	async runCaptureGroup(group: CaptureGroup): Promise<void> {
		const groupId = group.id;
		const rect = { ...group.rect };
		const modelOverride = group.modelOverride;
		const controller = new AbortController();
		this.captureAbortControllers[groupId] = controller;

		try {
			const region = await this.exportRegion(
				this.deps.getStrokes(),
				rect,
				{
					padding: 0,
					scale: 2,
					background: '#ffffff'
				},
				this.deps.getImages()
			);
			if (controller.signal.aborted) return;

			const result = await this.deps.recognizeWithModel(region, modelOverride, {
				signal: controller.signal,
				onProgress: (progress) => {
					if (controller.signal.aborted) return;
					this.deps.setCaptureOcrProgress(groupId, progress);
				}
			});
			if (controller.signal.aborted) return;

			if (this.deps.completeCaptureOcr(groupId, result)) {
				this.deps.onCaptureSettled(groupId);
			}
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') {
				if (controller.signal.aborted) return;
				if (this.deps.failCaptureOcr(groupId, 'OCR was interrupted. Rerun to try again.')) {
					this.deps.onCaptureSettled(groupId);
				}
				return;
			}
			const message = err instanceof Error ? err.message : 'OCR failed.';
			if (this.deps.failCaptureOcr(groupId, message)) {
				this.deps.onCaptureSettled(groupId);
			}
		} finally {
			if (this.captureAbortControllers[groupId] === controller) {
				delete this.captureAbortControllers[groupId];
			}
		}
	}

	rerunCaptureGroup(group: CaptureGroup): void {
		this.abortCapture(group.id);
		const liveGroup = this.deps.startCaptureOcr(
			group.id,
			this.deps.getModelLabel(group.modelOverride)
		);
		if (!liveGroup) return;
		void this.runCaptureGroup(liveGroup);
	}

	setCaptureModelOverride(group: CaptureGroup, override: OcrModelSelection | null): void {
		if (this.deps.setCaptureModelOverride(group.id, override)) {
			this.deps.onPersistCaptures();
		}
	}

	abortCapture(id: string): void {
		this.captureAbortControllers[id]?.abort();
		delete this.captureAbortControllers[id];
	}

	abortAll(): void {
		for (const id of Object.keys(this.captureAbortControllers)) {
			this.captureAbortControllers[id]?.abort();
			delete this.captureAbortControllers[id];
		}
	}
}
