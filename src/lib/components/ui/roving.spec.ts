import { describe, expect, it, vi } from 'vitest';
import { getRovingNextIndex, handleRovingKeydown } from './roving.ts';

describe('getRovingNextIndex', () => {
	it('navigates horizontally with wrap-around, Home, and End', () => {
		expect(getRovingNextIndex('ArrowRight', 0, 3, 'horizontal')).toBe(1);
		expect(getRovingNextIndex('ArrowRight', 2, 3, 'horizontal')).toBe(0);
		expect(getRovingNextIndex('ArrowLeft', 0, 3, 'horizontal')).toBe(2);
		expect(getRovingNextIndex('Home', 2, 3, 'horizontal')).toBe(0);
		expect(getRovingNextIndex('End', 0, 3, 'horizontal')).toBe(2);
		expect(getRovingNextIndex('ArrowDown', 0, 3, 'horizontal')).toBeNull();
		expect(getRovingNextIndex('ArrowUp', 0, 3, 'horizontal')).toBeNull();
	});

	it('navigates vertically with wrap-around, Home, and End', () => {
		expect(getRovingNextIndex('ArrowDown', 0, 3, 'vertical')).toBe(1);
		expect(getRovingNextIndex('ArrowDown', 2, 3, 'vertical')).toBe(0);
		expect(getRovingNextIndex('ArrowUp', 0, 3, 'vertical')).toBe(2);
		expect(getRovingNextIndex('Home', 1, 3, 'vertical')).toBe(0);
		expect(getRovingNextIndex('End', 1, 3, 'vertical')).toBe(2);
		expect(getRovingNextIndex('ArrowRight', 0, 3, 'vertical')).toBeNull();
		expect(getRovingNextIndex('ArrowLeft', 0, 3, 'vertical')).toBeNull();
	});

	it('returns null for empty collections or unhandled keys', () => {
		expect(getRovingNextIndex('ArrowRight', 0, 0, 'horizontal')).toBeNull();
		expect(getRovingNextIndex('Tab', 0, 3, 'both')).toBeNull();
	});
});

describe('handleRovingKeydown', () => {
	it('calls preventDefault and stopPropagation for handled keys only', () => {
		const onSelect = vi.fn();
		const focusItem = vi.fn();

		const arrowPreventDefault = vi.fn();
		const arrowStopPropagation = vi.fn();
		const arrowEvent = {
			key: 'ArrowDown',
			preventDefault: arrowPreventDefault,
			stopPropagation: arrowStopPropagation
		} as unknown as KeyboardEvent;

		expect(
			handleRovingKeydown(arrowEvent, {
				currentIndex: 0,
				count: 3,
				orientation: 'vertical',
				onSelect,
				focusItem
			})
		).toBe(true);
		expect(arrowPreventDefault).toHaveBeenCalledTimes(1);
		expect(arrowStopPropagation).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith(1);
		expect(focusItem).toHaveBeenCalledWith(1);

		const tabPreventDefault = vi.fn();
		const tabStopPropagation = vi.fn();
		const tabEvent = {
			key: 'Tab',
			preventDefault: tabPreventDefault,
			stopPropagation: tabStopPropagation
		} as unknown as KeyboardEvent;

		expect(
			handleRovingKeydown(tabEvent, {
				currentIndex: 0,
				count: 3,
				orientation: 'vertical',
				onSelect,
				focusItem
			})
		).toBe(false);
		expect(tabPreventDefault).not.toHaveBeenCalled();
		expect(tabStopPropagation).not.toHaveBeenCalled();
	});
});
