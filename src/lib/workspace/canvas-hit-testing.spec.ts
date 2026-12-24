import { describe, expect, it } from 'vitest';
import { findCaptureGroupAt, findImageAt } from './canvas-hit-testing.ts';
import { createTestCaptureGroup, createTestImage } from './test-helpers.ts';

const makeGroup = (id: string, x: number, y: number, width = 100, height = 60) =>
	createTestCaptureGroup(id, x, y, { width, height });

const makeImage = (id: string, x: number, y: number, width = 120, height = 80) =>
	createTestImage(id, x, y, { width, height });

describe('canvas-hit-testing', () => {
	it('returns the topmost capture group containing a world point', () => {
		const bottom = makeGroup('g1', 0, 0, 100, 100);
		const top = makeGroup('g2', 50, 50, 100, 100);

		expect(findCaptureGroupAt([bottom, top], 75, 75)?.id).toBe('g2');
		expect(findCaptureGroupAt([bottom, top], 20, 20)?.id).toBe('g1');
		expect(findCaptureGroupAt([bottom, top], 200, 200)).toBeUndefined();
	});

	it('returns the topmost image containing a world point', () => {
		const bottom = makeImage('img1', 10, 10, 100, 80);
		const top = makeImage('img2', 60, 40, 100, 80);

		expect(findImageAt([bottom, top], 70, 50)?.id).toBe('img2');
		expect(findImageAt([bottom, top], 20, 20)?.id).toBe('img1');
		expect(findImageAt([bottom, top], 300, 300)).toBeUndefined();
	});
});
