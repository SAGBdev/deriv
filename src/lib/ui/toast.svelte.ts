const DEFAULT_TOAST_DURATION_MS = 2400;

export type ToastTone = 'status' | 'error';
export type ToastPauseReason = 'hover' | 'focus' | 'manual';

const PAUSE_BITS: Record<ToastPauseReason, number> = {
	hover: 1,
	focus: 2,
	manual: 4
};

export interface ToastShowOptions {
	tone?: ToastTone;
	durationMs?: number;
}

export class ToastStore {
	message = $state<string | null>(null);
	tone = $state<ToastTone>('status');
	id = $state<number>(0);

	private timer: ReturnType<typeof setTimeout> | null = null;
	private timerStartedAt = 0;
	private remainingMs = 0;
	private pauseMask = 0;
	private readonly defaultDurationMs: number;

	constructor(defaultDurationMs: number = DEFAULT_TOAST_DURATION_MS) {
		this.defaultDurationMs = defaultDurationMs;
	}

	get isPaused(): boolean {
		return this.pauseMask !== 0;
	}

	private clearTimer(): void {
		if (this.timer !== null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
	}

	private scheduleTimer(id: number, delayMs: number): void {
		this.clearTimer();
		if (delayMs <= 0) {
			if (this.id === id) {
				this.clear();
			}
			return;
		}
		this.timerStartedAt = Date.now();
		this.timer = setTimeout(() => {
			if (this.id === id) {
				this.clear();
			}
		}, delayMs);
	}

	show(message: string, options?: ToastShowOptions | number): void {
		const resolvedOptions: ToastShowOptions =
			typeof options === 'number' ? { durationMs: options } : (options ?? {});
		const tone: ToastTone = resolvedOptions.tone ?? 'status';
		const durationMs = resolvedOptions.durationMs ?? this.defaultDurationMs;

		this.clearTimer();
		if (this.message === null) {
			this.pauseMask = 0;
		}

		const nextId = this.id + 1;
		this.id = nextId;
		this.message = message;
		this.tone = tone;

		if (tone === 'error') {
			this.remainingMs = 0;
			return;
		}

		this.remainingMs = Math.max(0, durationMs);
		if (this.pauseMask === 0) {
			this.scheduleTimer(nextId, this.remainingMs);
		}
	}

	pause(reason: ToastPauseReason = 'manual'): void {
		if (this.message === null) return;
		this.pauseMask |= PAUSE_BITS[reason];
		if (this.timer !== null) {
			const elapsed = Math.max(0, Date.now() - this.timerStartedAt);
			this.remainingMs = Math.max(0, this.remainingMs - elapsed);
			this.clearTimer();
		}
	}

	resume(reason: ToastPauseReason = 'manual'): void {
		this.pauseMask &= ~PAUSE_BITS[reason];
		if (
			this.pauseMask !== 0 ||
			this.message === null ||
			this.tone === 'error' ||
			this.timer !== null
		) {
			return;
		}
		this.scheduleTimer(this.id, this.remainingMs);
	}

	dismiss(): void {
		this.clear();
	}

	clear(): void {
		this.clearTimer();
		this.pauseMask = 0;
		this.remainingMs = 0;
		this.message = null;
		this.tone = 'status';
	}

	reset(): void {
		this.clear();
	}

	dispose(): void {
		this.clearTimer();
	}
}

export const toastStore = new ToastStore();

export function showToast(message: string, options?: ToastShowOptions): void {
	toastStore.show(message, options);
}

export function resetToast(): void {
	toastStore.reset();
}
