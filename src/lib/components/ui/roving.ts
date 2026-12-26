export type RovingOrientation = 'horizontal' | 'vertical' | 'both';

export interface RovingKeydownOptions {
	currentIndex: number;
	count: number;
	orientation?: RovingOrientation;
	onSelect: (nextIndex: number) => void;
	focusItem?: (nextIndex: number) => void;
}

export function getRovingNextIndex(
	key: string,
	currentIndex: number,
	count: number,
	orientation: RovingOrientation = 'horizontal'
): number | null {
	if (count <= 0) return null;

	const allowHorizontal = orientation === 'horizontal' || orientation === 'both';
	const allowVertical = orientation === 'vertical' || orientation === 'both';

	if (key === 'Home') return 0;
	if (key === 'End') return count - 1;

	if ((allowHorizontal && key === 'ArrowRight') || (allowVertical && key === 'ArrowDown')) {
		return (currentIndex + 1) % count;
	}

	if ((allowHorizontal && key === 'ArrowLeft') || (allowVertical && key === 'ArrowUp')) {
		return (currentIndex - 1 + count) % count;
	}

	return null;
}

export function handleRovingKeydown(e: KeyboardEvent, options: RovingKeydownOptions): boolean {
	const { currentIndex, count, orientation = 'horizontal', onSelect, focusItem } = options;
	const nextIndex = getRovingNextIndex(e.key, currentIndex, count, orientation);
	if (nextIndex === null) return false;

	e.preventDefault();
	e.stopPropagation();
	onSelect(nextIndex);

	if (focusItem) {
		focusItem(nextIndex);
	} else if (e.currentTarget instanceof HTMLElement) {
		const container = e.currentTarget.closest('[role="tablist"], [role="radiogroup"]');
		const items = container?.querySelectorAll<HTMLElement>('[role="tab"], [role="radio"]');
		items?.[nextIndex]?.focus();
	}

	return true;
}
