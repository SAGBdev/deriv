import { untrack } from 'svelte';

export interface AnnounceOptions {
	throttleKey?: string;
	minIntervalMs?: number;
}

const DEFAULT_PROGRESS_INTERVAL_MS = 1500;
const REPEAT_CLEAR_DELAY_MS = 16;

class LiveAnnouncerStore {
	politeMessage = $state('');
	assertiveMessage = $state('');

	private politeSeq = 0;
	private assertiveSeq = 0;
	private politeTimer: ReturnType<typeof setTimeout> | null = null;
	private assertiveTimer: ReturnType<typeof setTimeout> | null = null;
	private lastThrottledAt = new Map<string, number>();

	announcePolite(rawMessage: string, options?: AnnounceOptions): void {
		const message = rawMessage.trim();
		if (!message) return;

		if (options?.throttleKey) {
			const now = Date.now();
			const minInterval = options.minIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS;
			const lastTime = this.lastThrottledAt.get(options.throttleKey);
			if (lastTime !== undefined && now - lastTime < minInterval) {
				return;
			}
			this.lastThrottledAt.set(options.throttleKey, now);
		}

		this.politeSeq += 1;
		const seq = this.politeSeq;
		if (this.politeTimer !== null) {
			clearTimeout(this.politeTimer);
			this.politeTimer = null;
		}

		if (untrack(() => this.politeMessage) === message) {
			this.politeMessage = '';
			this.politeTimer = setTimeout(() => {
				if (this.politeSeq === seq) {
					this.politeMessage = message;
					this.politeTimer = null;
				}
			}, REPEAT_CLEAR_DELAY_MS);
			return;
		}

		this.politeMessage = message;
	}

	announceAssertive(rawMessage: string): void {
		const message = rawMessage.trim();
		if (!message) return;

		this.assertiveSeq += 1;
		const seq = this.assertiveSeq;
		if (this.assertiveTimer !== null) {
			clearTimeout(this.assertiveTimer);
			this.assertiveTimer = null;
		}

		if (untrack(() => this.assertiveMessage) === message) {
			this.assertiveMessage = '';
			this.assertiveTimer = setTimeout(() => {
				if (this.assertiveSeq === seq) {
					this.assertiveMessage = message;
					this.assertiveTimer = null;
				}
			}, REPEAT_CLEAR_DELAY_MS);
			return;
		}

		this.assertiveMessage = message;
	}

	clearThrottle(throttleKey: string): void {
		this.lastThrottledAt.delete(throttleKey);
	}

	reset(): void {
		this.politeSeq += 1;
		this.assertiveSeq += 1;
		if (this.politeTimer !== null) {
			clearTimeout(this.politeTimer);
			this.politeTimer = null;
		}
		if (this.assertiveTimer !== null) {
			clearTimeout(this.assertiveTimer);
			this.assertiveTimer = null;
		}
		this.politeMessage = '';
		this.assertiveMessage = '';
		this.lastThrottledAt.clear();
	}
}

export const announcer = new LiveAnnouncerStore();

export function announcePolite(message: string, options?: AnnounceOptions): void {
	announcer.announcePolite(message, options);
}

export function announceAssertive(message: string): void {
	announcer.announceAssertive(message);
}

export function clearAnnouncerThrottle(throttleKey: string): void {
	announcer.clearThrottle(throttleKey);
}

export function resetAnnouncer(): void {
	announcer.reset();
}
