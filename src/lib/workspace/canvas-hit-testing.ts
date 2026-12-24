import type { CanvasImage, CaptureGroup } from './types.ts';

export function findCaptureGroupAt(
	captureGroups: readonly CaptureGroup[],
	wx: number,
	wy: number
): CaptureGroup | undefined {
	for (let i = captureGroups.length - 1; i >= 0; i--) {
		const g = captureGroups[i];
		if (
			wx >= g.rect.x &&
			wx <= g.rect.x + g.rect.width &&
			wy >= g.rect.y &&
			wy <= g.rect.y + g.rect.height
		) {
			return g;
		}
	}
	return undefined;
}

export function findImageAt(
	images: readonly CanvasImage[],
	wx: number,
	wy: number
): CanvasImage | undefined {
	for (let i = images.length - 1; i >= 0; i--) {
		const img = images[i];
		if (
			wx >= img.rect.x &&
			wx <= img.rect.x + img.rect.width &&
			wy >= img.rect.y &&
			wy <= img.rect.y + img.rect.height
		) {
			return img;
		}
	}
	return undefined;
}
