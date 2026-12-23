const DEFAULT_TOAST_DURATION_MS = 2400;

export class ToastStore {
	message = $state<string | null>(null);
	private timer: ReturnType<typeof setTimeout> | null = null;
	private readonly defaultDurationMs: number;

	constructor(defaultDurationMs: number = DEFAULT_TOAST_DURATION_MS) {
		this.defaultDurationMs = defaultDurationMs;
	}

	show(message: string, durationMs: number = this.defaultDurationMs): void {
		this.message = message;
		if (this.timer !== null) {
			clearTimeout(this.timer);
		}
		this.timer = setTimeout(() => {
			if (this.message === message) {
				this.message = null;
			}
			this.timer = null;
		}, durationMs);
	}

	clear(): void {
		if (this.timer !== null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		this.message = null;
	}

	reset(): void {
		this.clear();
	}

	dispose(): void {
		if (this.timer !== null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
	}
}

export const toastStore = new ToastStore();

export function resetToast(): void {
	toastStore.reset();
}
