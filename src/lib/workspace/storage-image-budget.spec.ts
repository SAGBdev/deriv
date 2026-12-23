import { describe, expect, it } from 'vitest';
import {
	applyImageStorageBudget,
	planFullImageWrite,
	planImageDeltaWrite,
	selectImagesWithinBudget
} from './storage-image-budget.ts';
import type { PersistedCanvasImage } from './storage-schema.ts';

function makeImage(id: string, blobSize: number): PersistedCanvasImage {
	return {
		id,
		rect: { x: 10, y: 20, width: 100, height: 60 },
		blob: new Blob([new Uint8Array(blobSize)], { type: 'image/webp' })
	};
}

describe('storage-image-budget', () => {
	describe('selectImagesWithinBudget', () => {
		it('keeps newest items within budget and preserves relative order in kept and evicted lists', () => {
			const items = [
				{ id: 'old', size: 60 },
				{ id: 'mid', size: 50 },
				{ id: 'new', size: 40 }
			];
			const result = selectImagesWithinBudget(items, (item) => item.size, 95);

			expect(result.kept.map((i) => i.id)).toEqual(['mid', 'new']);
			expect(result.evicted.map((i) => i.id)).toEqual(['old']);
		});

		it('evicts zero-size items and handles negative budgets as zero', () => {
			const items = [
				{ id: 'empty', size: 0 },
				{ id: 'a', size: 10 }
			];
			expect(selectImagesWithinBudget(items, (i) => i.size, -5)).toEqual({
				kept: [],
				evicted: items
			});
			expect(selectImagesWithinBudget(items, (i) => i.size, 100)).toEqual({
				kept: [{ id: 'a', size: 10 }],
				evicted: [{ id: 'empty', size: 0 }]
			});
		});
	});

	describe('applyImageStorageBudget', () => {
		it('returns cloned image records for kept images', () => {
			const img = makeImage('a', 32);
			const result = applyImageStorageBudget([img], 100);

			expect(result).toHaveLength(1);
			expect(result[0]).toEqual(img);
			expect(result[0]).not.toBe(img);
			expect(result[0].rect).not.toBe(img.rect);
		});
	});

	describe('planFullImageWrite', () => {
		it('sets clearStore=true and records budgeted order and sizes', () => {
			const plan = planFullImageWrite([makeImage('old', 60), makeImage('new', 40)], 50);

			expect(plan.clearStore).toBe(true);
			expect(plan.deleteIds).toEqual([]);
			expect(plan.order).toEqual(['new']);
			expect(plan.sizes).toEqual({ new: 40 });
			expect(plan.put.map((i) => i.id)).toEqual(['new']);
		});
	});

	describe('planImageDeltaWrite', () => {
		it('evicts oldest ids, excludes evicted puts, merges deleteIds, and does not mutate knownSizes', () => {
			const knownSizes = { old: 60, keep: 30 };
			const plan = planImageDeltaWrite(
				{
					put: [makeImage('huge-old', 80), makeImage('fresh', 50)],
					deleteIds: ['removed'],
					order: ['huge-old', 'old', 'keep', 'fresh']
				},
				knownSizes,
				90
			);

			expect(plan.clearStore).toBe(false);
			expect(plan.order).toEqual(['keep', 'fresh']);
			expect(plan.sizes).toEqual({ keep: 30, fresh: 50 });
			expect(plan.put.map((i) => i.id)).toEqual(['fresh']);
			expect(plan.deleteIds).toEqual(['removed', 'huge-old', 'old']);
			expect(knownSizes).toEqual({ old: 60, keep: 30 });
		});
	});
});
