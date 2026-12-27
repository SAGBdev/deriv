import type { SaveCanvasStateInput, SaveCanvasStateOptions } from './storage.ts';

export interface QueuedStateWrite {
	kind: 'state';
	snapshot: SaveCanvasStateInput;
	strokesDirty: boolean;
	strokesVersion: number | null;
	epoch: number;
	resolve: () => void;
	reject: (err: unknown) => void;
}

export interface QueuedOtherWrite {
	kind: 'other';
	task: () => Promise<void> | void;
	resolve: () => void;
	reject: (err: unknown) => void;
}

export type QueuedWrite = QueuedStateWrite | QueuedOtherWrite;

export interface PersistenceWriteQueueOptions {
	saveState: (
		snapshot: SaveCanvasStateInput,
		options?: SaveCanvasStateOptions
	) => Promise<boolean | void> | boolean | void;
	onStateWriteComplete?: (
		item: QueuedStateWrite,
		outcome: boolean | void,
		isCurrentEpoch: boolean
	) => void;
	onStateWriteError?: (item: QueuedStateWrite, isCurrentEpoch: boolean) => void;
}

export class PersistenceWriteQueue {
	private writeEpoch = 0;
	private writeQueue: QueuedWrite[] = [];
	private writeInFlight = false;

	private readonly saveState: PersistenceWriteQueueOptions['saveState'];
	private readonly onStateWriteComplete?: PersistenceWriteQueueOptions['onStateWriteComplete'];
	private readonly onStateWriteError?: PersistenceWriteQueueOptions['onStateWriteError'];

	constructor(options: PersistenceWriteQueueOptions) {
		this.saveState = options.saveState;
		this.onStateWriteComplete = options.onStateWriteComplete;
		this.onStateWriteError = options.onStateWriteError;
	}

	get epoch(): number {
		return this.writeEpoch;
	}

	advanceEpoch(): number {
		this.writeEpoch += 1;
		return this.writeEpoch;
	}

	enqueueStateWrite(
		snapshot: SaveCanvasStateInput,
		strokesDirty: boolean,
		strokesVersion: number | null
	): Promise<void> {
		const tail = this.writeQueue[this.writeQueue.length - 1];
		if (tail?.kind === 'state') {
			tail.snapshot = strokesDirty ? snapshot : { ...snapshot, strokes: tail.snapshot.strokes };
			tail.strokesDirty = tail.strokesDirty || strokesDirty;
			if (strokesDirty) {
				tail.strokesVersion = strokesVersion;
			}
			return Promise.resolve();
		}
		return new Promise<void>((resolve, reject) => {
			this.writeQueue.push({
				kind: 'state',
				snapshot,
				strokesDirty,
				strokesVersion,
				epoch: this.writeEpoch,
				resolve,
				reject
			});
			if (!this.writeInFlight) {
				this.drainWriteQueue();
			}
		});
	}

	enqueueWrite(task: () => Promise<void> | void): Promise<void> {
		return new Promise<void>((resolve, reject) => {
			this.writeQueue.push({ kind: 'other', task, resolve, reject });
			if (!this.writeInFlight) {
				this.drainWriteQueue();
			}
		});
	}

	private drainWriteQueue(): void {
		const next = this.writeQueue.shift();
		if (!next) {
			this.writeInFlight = false;
			return;
		}
		this.writeInFlight = true;
		let result: Promise<boolean | void> | boolean | void;
		try {
			result =
				next.kind === 'state'
					? this.saveState(next.snapshot, { strokesDirty: next.strokesDirty })
					: next.task();
		} catch (err) {
			if (next.kind === 'state') {
				this.onStateWriteError?.(next, next.epoch === this.writeEpoch);
			}
			next.reject(err);
			this.drainWriteQueue();
			return;
		}
		if (result instanceof Promise) {
			void result.then(
				(outcome) => {
					if (next.kind === 'state') {
						this.onStateWriteComplete?.(next, outcome, next.epoch === this.writeEpoch);
					}
					next.resolve();
					this.drainWriteQueue();
				},
				(err: unknown) => {
					if (next.kind === 'state') {
						this.onStateWriteError?.(next, next.epoch === this.writeEpoch);
					}
					next.reject(err);
					this.drainWriteQueue();
				}
			);
		} else {
			if (next.kind === 'state') {
				this.onStateWriteComplete?.(next, result, next.epoch === this.writeEpoch);
			}
			next.resolve();
			this.drainWriteQueue();
		}
	}
}
