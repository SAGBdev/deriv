import type { Camera } from '#lib/canvas/types.ts';
import {
	computeLinkCurve,
	distanceToLinkCurve,
	isPointWithinCurveBounds
} from './link-geometry.ts';
import type { CanvasImage, CaptureGroup, CaptureLink } from './types.ts';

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

export function findLinkAt(
	links: readonly CaptureLink[],
	captureById: ReadonlyMap<string, CaptureGroup>,
	camera: Camera,
	wx: number,
	wy: number
): CaptureLink | undefined {
	const threshold = 10 / camera.zoom;
	const edgePad = 5 / camera.zoom;
	let closest: CaptureLink | undefined;
	let closestDist = threshold;
	for (const link of links) {
		const fromGroup = captureById.get(link.fromId);
		const toGroup = captureById.get(link.toId);
		if (!fromGroup || !toGroup) continue;
		const curve = computeLinkCurve(fromGroup.rect, toGroup.rect, edgePad);
		if (!isPointWithinCurveBounds(wx, wy, curve, closestDist)) continue;
		const dist = distanceToLinkCurve(wx, wy, curve);
		if (dist <= closestDist) {
			closestDist = dist;
			closest = link;
		}
	}
	return closest;
}
