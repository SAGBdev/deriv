import katex from 'katex';
import { worldToScreen } from '#lib/canvas/camera.ts';
import type { Camera, Rect } from '#lib/canvas/types.ts';
import type { PopoverLayout } from './types.ts';

export const INLINE_POPOVER_MIN_WIDTH = 260;
export const INLINE_POPOVER_MIN_HEIGHT = 150;

/**
 * Computes whether a capture popover fits inline inside the selection box
 * or should float beside it, clamped within the canvas stage bounds.
 */
export function computePopoverLayout(
	worldRect: Rect,
	currentCamera: Camera,
	stageWidth: number,
	stageHeight: number
): PopoverLayout {
	const bottomRight = worldToScreen(
		worldRect.x + worldRect.width,
		worldRect.y + worldRect.height,
		currentCamera
	);
	const topLeft = worldToScreen(worldRect.x, worldRect.y, currentCamera);
	const margin = 16;

	const screenX = topLeft.x;
	const screenY = topLeft.y;
	const screenW = bottomRight.x - topLeft.x;
	const screenH = bottomRight.y - topLeft.y;

	const fitsInStage =
		screenX >= margin &&
		screenY >= margin &&
		screenX + screenW <= stageWidth - margin &&
		screenY + screenH <= stageHeight - margin;

	if (screenW >= INLINE_POPOVER_MIN_WIDTH && screenH >= INLINE_POPOVER_MIN_HEIGHT && fitsInStage) {
		const inset = 4;
		return {
			inline: true,
			left: screenX + inset,
			top: screenY + inset,
			width: screenW - inset * 2,
			height: screenH - inset * 2
		};
	}

	const popoverWidth = Math.min(380, Math.max(0, stageWidth - margin * 2));
	const popoverHeight = Math.min(320, Math.max(0, stageHeight - margin * 2));

	let left = bottomRight.x + 14;
	if (left + popoverWidth > stageWidth - margin) {
		left = topLeft.x - popoverWidth - 14;
	}
	left = Math.min(Math.max(margin, left), Math.max(margin, stageWidth - popoverWidth - margin));

	let top = topLeft.y;
	if (top + popoverHeight > stageHeight - margin) {
		top = stageHeight - popoverHeight - margin;
	}
	top = Math.max(margin, top);

	return { inline: false, left, top, width: null, height: null };
}

/**
 * Renders a LaTeX string to HTML using KaTeX in display mode.
 */
export function renderKatex(source: string): string {
	const trimmed = source.trim();
	if (!trimmed) return '';
	return katex.renderToString(trimmed, {
		displayMode: true,
		throwOnError: false,
		strict: 'ignore'
	});
}
