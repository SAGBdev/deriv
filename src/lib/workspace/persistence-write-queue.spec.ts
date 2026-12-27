import { describe, expect, it, vi } from 'vitest';
import type { Stroke } from '#lib/canvas/types.ts';
import { PersistenceWriteQueue, type QueuedStateWrite } from './persistence-write-queue.ts';
import type { SaveCanvasStateInput } from './storage.ts';

function makeSnapshot(cameraX: number, strokeIds: string[]): SaveCanvasStateInput {
	const strokes: Stroke[] = strokeIds.map((id) => ({
		id,
		color: '#171614',
		baseWidth: 4,
		bounds: { x: 0, y: 0, width: 10, height: 10 },
		points: [{ x: 0, y: 0, pressure: 0.5 }]
	}));
	return {
		camera: { x: cameraX, y: 0, zoom: 1 },
		strokes,
		captures: [],
		imageRefs: []
	};
}

describe('PersistenceWriteQueue', () => {
	it('coalesces consecutive trailing state writes while preserving dirty strokes and version', async () => {
		const calls: Array<{ cameraX: number; strokesDirty: boolean; strokeCount: number }> = [];
		const completed: Array<{ strokesDirty: boolean; strokesVersion: number | null }> = [];
		let releaseFirst!: () => void;
		const gate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		const queue = new PersistenceWriteQueue({
			saveState: async (snapshot, options) => {
				calls.push({
					cameraX: snapshot.camera.x,
					strokesDirty: Boolean(options?.strokesDirty),
					strokeCount: snapshot.strokes.length
				});
				if (calls.length === 1) {
					await gate;
				}
				return true;
			},
			onStateWriteComplete: (item: QueuedStateWrite) => {
				completed.push({
					strokesDirty: item.strokesDirty,
					strokesVersion: item.strokesVersion
				});
			}
		});

		const p1 = queue.enqueueStateWrite(makeSnapshot(1, ['s1']), true, 1);
		const p2 = queue.enqueueStateWrite(makeSnapshot(2, ['s1', 's2']), true, 2);
		const p3 = queue.enqueueStateWrite(makeSnapshot(3, []), false, 2);
		expect(calls).toHaveLength(1);

		releaseFirst();
		await Promise.all([p1, p2, p3]);

		expect(calls).toEqual([
			{ cameraX: 1, strokesDirty: true, strokeCount: 1 },
			{ cameraX: 3, strokesDirty: true, strokeCount: 2 }
		]);
		expect(completed).toEqual([
			{ strokesDirty: true, strokesVersion: 1 },
			{ strokesDirty: true, strokesVersion: 2 }
		]);
	});

	it('serializes mixed state and other writes in FIFO order and tracks writeEpoch', async () => {
		const order: string[] = [];
		const epochFlags: boolean[] = [];
		let releaseFirst!: () => void;
		const gate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});

		const queue = new PersistenceWriteQueue({
			saveState: async () => {
				order.push('state');
				await gate;
				return true;
			},
			onStateWriteComplete: (_item, _outcome, isCurrentEpoch) => {
				epochFlags.push(isCurrentEpoch);
			}
		});

		const statePromise = queue.enqueueStateWrite(makeSnapshot(0, ['s1']), true, 1);
		expect(queue.advanceEpoch()).toBe(1);
		const otherPromise = queue.enqueueWrite(() => {
			order.push('other');
		});

		releaseFirst();
		await Promise.all([statePromise, otherPromise]);

		expect(order).toEqual(['state', 'other']);
		expect(epochFlags).toEqual([false]);
	});

	it('forwards synchronous and rejected state write errors and keeps draining the queue', async () => {
		const onStateWriteError = vi.fn();
		const afterError = vi.fn();
		let attempt = 0;

		const queue = new PersistenceWriteQueue({
			saveState: () => {
				attempt += 1;
				if (attempt === 1) {
					throw new Error('sync boom');
				}
				return Promise.reject(new Error('async boom'));
			},
			onStateWriteError
		});

		await expect(queue.enqueueStateWrite(makeSnapshot(1, ['s1']), true, 1)).rejects.toThrow(
			'sync boom'
		);
		await expect(queue.enqueueStateWrite(makeSnapshot(2, ['s1']), true, 2)).rejects.toThrow(
			'async boom'
		);
		await queue.enqueueWrite(afterError);

		expect(onStateWriteError).toHaveBeenCalledTimes(2);
		expect(afterError).toHaveBeenCalledTimes(1);
	});
});
