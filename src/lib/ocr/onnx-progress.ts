import type { OnnxWorkerResponse } from './onnx-protocol';

export const PROGRESS_THROTTLE_MS = 100;

export interface OnnxProgressInfo {
	status?: string;
	file?: string;
	progress?: number;
}

export function createProgressCallback(
	requestId: number,
	emit: (msg: OnnxWorkerResponse) => void
): (info: OnnxProgressInfo) => void {
	const lastProgressByFile = new Map<string, number>();
	const lastEmitTimeByFile = new Map<string, number>();

	return (info: OnnxProgressInfo) => {
		if (info.status === 'progress' && typeof info.progress === 'number') {
			const fileKey = info.file ?? '';
			const roundedProgress = Math.round(info.progress);
			const prevProgress = lastProgressByFile.get(fileKey);
			if (prevProgress === roundedProgress) return;

			const now = performance.now();
			const prevTime = lastEmitTimeByFile.get(fileKey);
			const isFirst = prevProgress === undefined;
			const isComplete = roundedProgress >= 100;
			if (
				!isFirst &&
				!isComplete &&
				prevTime !== undefined &&
				now - prevTime < PROGRESS_THROTTLE_MS
			) {
				return;
			}

			lastProgressByFile.set(fileKey, roundedProgress);
			lastEmitTimeByFile.set(fileKey, now);
			emit({
				type: 'progress',
				id: requestId,
				progress: {
					status: 'downloading',
					file: info.file,
					progress: roundedProgress,
					message: `Loading ${info.file ?? 'model'} (${roundedProgress}%)…`
				}
			});
		} else if (info.status === 'ready') {
			emit({
				type: 'progress',
				id: requestId,
				progress: {
					status: 'ready',
					message: 'Model ready.'
				}
			});
		}
	};
}
