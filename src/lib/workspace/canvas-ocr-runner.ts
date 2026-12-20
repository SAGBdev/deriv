import { exportRegionToPng } from '#lib/canvas/export.ts';
import type { Rect, Stroke } from '#lib/canvas/types.ts';
import type {
	OcrInput,
	OcrModelSelection,
	OcrRecognizeOptions,
	OcrResult
} from '#lib/ocr/types.ts';
import type { CanvasImage, CaptureGroup } from './types.ts';

export type ExportRegionFn = (
	strokes: readonly Stroke[],
	rect: Rect,
	options: { padding: number; scale: number; background: string },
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
	hasCaptureGroup: (id: string) => boolean;
	onCaptureSettled: () => void;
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
		const controller = new AbortController();
		this.captureAbortControllers[group.id] = controller;

		try {
			const region = await this.exportRegion(
				this.deps.getStrokes(),
				group.rect,
				{
					padding: 0,
					scale: 2,
					background: '#ffffff'
				},
				this.deps.getImages()
			);
			if (controller.signal.aborted) return;

			const result = await this.deps.recognizeWithModel(region, group.modelOverride, {
				signal: controller.signal,
				onProgress: (progress) => {
					if (!controller.signal.aborted) {
						group.ocrProgress = progress;
					}
				}
			});
			if (controller.signal.aborted) return;

			group.latex = result.latex;
			group.ocrNote = result.note ?? null;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			group.ocrError = err instanceof Error ? err.message : 'OCR failed.';
		} finally {
			if (this.captureAbortControllers[group.id] === controller) {
				delete this.captureAbortControllers[group.id];
			}
			if (!controller.signal.aborted) {
				group.isRecognizing = false;
				group.ocrProgress = null;
				if (this.deps.hasCaptureGroup(group.id)) {
					group.open = true;
					this.deps.onCaptureSettled();
				}
			}
		}
	}

	rerunCaptureGroup(group: CaptureGroup): void {
		this.abortCapture(group.id);
		group.isRecognizing = true;
		group.ocrError = null;
		group.ocrNote = null;
		group.ocrProgress = null;
		group.modelLabel = this.deps.getModelLabel(group.modelOverride);
		void this.runCaptureGroup(group);
	}

	setCaptureModelOverride(group: CaptureGroup, override: OcrModelSelection | null): void {
		group.modelOverride = override;
		this.deps.onPersistCaptures();
		this.rerunCaptureGroup(group);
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
