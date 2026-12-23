import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	activeFocusableElement,
	focusFirst,
	isFocusableElement,
	restoreFocusAfterTick,
	type FocusCandidate
} from './focus.ts';

interface MockElementOptions {
	isConnected?: boolean;
	disabled?: boolean;
	hidden?: boolean;
	tabIndex?: number;
	hasTabIndexAttr?: boolean;
	visible?: boolean;
	tagName?: string;
	type?: string;
	inertAncestor?: boolean;
}

function createMockElement(opts: MockElementOptions = {}) {
	const focus = vi.fn();
	const hasTabIndexAttr = opts.hasTabIndexAttr ?? false;
	const disabled = opts.disabled ?? false;
	const visible = opts.visible ?? true;

	const el = {
		isConnected: opts.isConnected ?? true,
		disabled,
		hidden: opts.hidden ?? false,
		tabIndex: opts.tabIndex ?? 0,
		tagName: opts.tagName ?? 'BUTTON',
		type: opts.type ?? '',
		focus,
		hasAttribute: (name: string) => {
			if (name === 'disabled') return disabled;
			if (name === 'tabindex') return hasTabIndexAttr;
			return false;
		},
		closest: (selector: string) => {
			if (opts.inertAncestor && selector.includes('[inert]')) return {};
			return null;
		},
		checkVisibility: () => visible
	} as unknown as HTMLElement;

	return { el, focus };
}

describe('a11y focus helper', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('focuses the highest-priority connected, visible, focusable candidate', () => {
		const first = createMockElement();
		const second = createMockElement();

		const result = focusFirst([first.el, second.el]);

		expect(result).toBe(first.el);
		expect(first.focus).toHaveBeenCalledTimes(1);
		expect(second.focus).not.toHaveBeenCalled();
	});

	it('skips null, disconnected, disabled, hidden, inert, and non-focusable candidates', () => {
		const disconnected = createMockElement({ isConnected: false });
		const disabled = createMockElement({ disabled: true });
		const hidden = createMockElement({ hidden: true });
		const invisible = createMockElement({ visible: false });
		const inert = createMockElement({ inertAncestor: true });
		const hiddenInput = createMockElement({ tagName: 'INPUT', type: 'hidden', tabIndex: 0 });
		const nonFocusable = createMockElement({ tabIndex: -1, hasTabIndexAttr: false });
		const landmark = createMockElement({ tabIndex: -1, hasTabIndexAttr: true });

		const result = focusFirst([
			null,
			undefined,
			disconnected.el,
			disabled.el,
			hidden.el,
			invisible.el,
			inert.el,
			hiddenInput.el,
			nonFocusable.el,
			landmark.el
		]);

		expect(result).toBe(landmark.el);
		expect(disconnected.focus).not.toHaveBeenCalled();
		expect(disabled.focus).not.toHaveBeenCalled();
		expect(hidden.focus).not.toHaveBeenCalled();
		expect(invisible.focus).not.toHaveBeenCalled();
		expect(inert.focus).not.toHaveBeenCalled();
		expect(hiddenInput.focus).not.toHaveBeenCalled();
		expect(nonFocusable.focus).not.toHaveBeenCalled();
		expect(landmark.focus).toHaveBeenCalledTimes(1);
	});

	it('resolves CSS selectors and lazy resolver functions after tick()', async () => {
		const fallback = createMockElement({ tabIndex: -1, hasTabIndexAttr: true });
		const querySelector = vi.fn((selector: string) =>
			selector === '#workspace-main' ? fallback.el : null
		);
		vi.stubGlobal('document', { querySelector });

		let lazyTarget: HTMLElement | null = null;
		const candidates: FocusCandidate[] = [() => lazyTarget, '.missing-target', '#workspace-main'];

		const promise = restoreFocusAfterTick(candidates);
		// Even if lazyTarget stays null, selector fallback resolves after tick()
		const result = await promise;

		expect(result).toBe(fallback.el);
		expect(querySelector).toHaveBeenCalledWith('.missing-target');
		expect(querySelector).toHaveBeenCalledWith('#workspace-main');
		expect(fallback.focus).toHaveBeenCalledTimes(1);

		// When lazy resolver yields a connected element after tick(), it wins over selector fallback
		const lateEl = createMockElement();
		fallback.focus.mockClear();
		const latePromise = restoreFocusAfterTick([() => lazyTarget, '#workspace-main']);
		lazyTarget = lateEl.el;
		const lateResult = await latePromise;

		expect(lateResult).toBe(lateEl.el);
		expect(lateEl.focus).toHaveBeenCalledTimes(1);
		expect(fallback.focus).not.toHaveBeenCalled();
	});

	it('returns the active focusable element excluding document.body', () => {
		expect(activeFocusableElement()).toBeNull();

		const body = createMockElement({ tagName: 'BODY' });
		const btn = createMockElement();
		const disconnected = createMockElement({ isConnected: false });

		vi.stubGlobal('document', { body: body.el, activeElement: body.el });
		expect(activeFocusableElement()).toBeNull();

		vi.stubGlobal('document', { body: body.el, activeElement: disconnected.el });
		expect(activeFocusableElement()).toBeNull();

		vi.stubGlobal('document', { body: body.el, activeElement: btn.el });
		expect(activeFocusableElement()).toBe(btn.el);
	});

	it('returns null safely when no candidate is focusable or document is unavailable', async () => {
		const disconnected = createMockElement({ isConnected: false });
		expect(isFocusableElement(null)).toBe(false);
		expect(isFocusableElement(disconnected.el)).toBe(false);

		const result = await restoreFocusAfterTick([null, undefined, '.nonexistent', disconnected.el]);

		expect(result).toBeNull();
		expect(disconnected.focus).not.toHaveBeenCalled();
	});

	it('cancels superseded restoreFocusAfterTick calls so only the latest call focuses', async () => {
		const firstTarget = createMockElement();
		const secondTarget = createMockElement();

		const firstPromise = restoreFocusAfterTick([firstTarget.el]);
		const secondPromise = restoreFocusAfterTick([secondTarget.el]);

		const [firstResult, secondResult] = await Promise.all([firstPromise, secondPromise]);

		expect(firstResult).toBeNull();
		expect(firstTarget.focus).not.toHaveBeenCalled();
		expect(secondResult).toBe(secondTarget.el);
		expect(secondTarget.focus).toHaveBeenCalledTimes(1);
	});
});
