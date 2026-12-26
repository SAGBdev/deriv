import { exportRegionToPng } from '#lib/canvas/export.ts';
import type { ExportOptions, Rect, Stroke } from '#lib/canvas/types.ts';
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
	getCaptureGroup: (id: string) => CaptureGroup | undefined;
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
					const liveGroup = this.deps.getCaptureGroup(groupId);
					if (liveGroup) {
						liveGroup.ocrProgress = progress;
					}
				}
			});
			if (controller.signal.aborted) return;

			const liveGroup = this.deps.getCaptureGroup(groupId);
			if (!liveGroup) return;
			liveGroup.latex = result.latex;
			liveGroup.ocrNote = result.note ?? null;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') {
				if (controller.signal.aborted) return;
				const liveGroup = this.deps.getCaptureGroup(groupId);
				if (liveGroup) {
					liveGroup.ocrError = 'OCR was interrupted. Rerun to try again.';
				}
				return;
			}
			const liveGroup = this.deps.getCaptureGroup(groupId);
			if (liveGroup) {
				liveGroup.ocrError = err instanceof Error ? err.message : 'OCR failed.';
			}
		} finally {
			if (this.captureAbortControllers[groupId] === controller) {
				delete this.captureAbortControllers[groupId];
			}
			if (!controller.signal.aborted) {
				const liveGroup = this.deps.getCaptureGroup(groupId);
				if (liveGroup) {
					liveGroup.isRecognizing = false;
					liveGroup.ocrProgress = null;
					this.deps.onCaptureSettled(groupId);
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
