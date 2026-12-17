import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	announceAssertive,
	announcePolite,
	announcer,
	clearAnnouncerThrottle,
	resetAnnouncer
} from './announcer.svelte.ts';

describe('LiveAnnouncerStore', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		resetAnnouncer();
	});

	afterEach(() => {
		resetAnnouncer();
		vi.useRealTimers();
	});

	it('updates polite and assertive messages immediately for distinct announcements', () => {
		announcePolite('Copied LaTeX to clipboard.');
		expect(announcer.politeMessage).toBe('Copied LaTeX to clipboard.');

		announceAssertive('OCR error: Network failed');
		expect(announcer.assertiveMessage).toBe('OCR error: Network failed');
	});

	it('clears and re-announces repeated identical polite and assertive messages', () => {
		announcePolite('Copied');
		expect(announcer.politeMessage).toBe('Copied');

		announcePolite('Copied');
		expect(announcer.politeMessage).toBe('');
		vi.advanceTimersByTime(20);
		expect(announcer.politeMessage).toBe('Copied');

		announceAssertive('Camera denied');
		expect(announcer.assertiveMessage).toBe('Camera denied');

		announceAssertive('Camera denied');
		expect(announcer.assertiveMessage).toBe('');
		vi.advanceTimersByTime(20);
		expect(announcer.assertiveMessage).toBe('Camera denied');
	});

	it('throttles rapid progress announcements per key until interval elapses or key is cleared', () => {
		announcePolite('Loading model 10%', { throttleKey: 'ocr:cap-1', minIntervalMs: 1500 });
		expect(announcer.politeMessage).toBe('Loading model 10%');

		vi.advanceTimersByTime(500);
		announcePolite('Loading model 25%', { throttleKey: 'ocr:cap-1', minIntervalMs: 1500 });
		expect(announcer.politeMessage).toBe('Loading model 10%');

		vi.advanceTimersByTime(1100);
		announcePolite('Loading model 80%', { throttleKey: 'ocr:cap-1', minIntervalMs: 1500 });
		expect(announcer.politeMessage).toBe('Loading model 80%');

		clearAnnouncerThrottle('ocr:cap-1');
		announcePolite('Loading model 100%', { throttleKey: 'ocr:cap-1', minIntervalMs: 1500 });
		expect(announcer.politeMessage).toBe('Loading model 100%');
	});
});
