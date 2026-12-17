import { describe, expect, it } from 'vitest';
import { getRovingNextIndex } from './roving.ts';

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
