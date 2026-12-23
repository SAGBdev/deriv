import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFocusRegistry, focusTarget } from './focus-registry.ts';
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
	docOrder?: number;
}

function createMockElement(opts: MockElementOptions = {}) {
	const focus = vi.fn();
	const hasTabIndexAttr = opts.hasTabIndexAttr ?? false;
	const disabled = opts.disabled ?? false;
	const visible = opts.visible ?? true;
	const docOrder = opts.docOrder;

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
		checkVisibility: () => visible,
		...(docOrder !== undefined
			? {
					__docOrder: docOrder,
					compareDocumentPosition: (other: { __docOrder?: number }) => {
						const otherOrder = other.__docOrder ?? 0;
						if (docOrder < otherOrder) return 4; // DOCUMENT_POSITION_FOLLOWING
						if (docOrder > otherOrder) return 2; // DOCUMENT_POSITION_PRECEDING
						return 0;
					}
				}
			: {})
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

	it('resolves typed focus targets and lazy resolver functions after tick()', async () => {
		const registry = createFocusRegistry();
		const fallback = createMockElement({ tabIndex: -1, hasTabIndexAttr: true });
		registry.register('workspace-main', fallback.el);

		let lazyTarget: HTMLElement | null = null;
		const candidates: FocusCandidate[] = [
			() => lazyTarget,
			focusTarget('inspector-reopen'),
			focusTarget('workspace-main')
		];

		const promise = restoreFocusAfterTick(candidates, { registry });
		const result = await promise;

		expect(result).toBe(fallback.el);
		expect(fallback.focus).toHaveBeenCalledTimes(1);
		expect(fallback.focus).toHaveBeenCalledWith();

		// When lazy resolver yields a connected element after tick(), it wins over registry fallback
		const lateEl = createMockElement();
		fallback.focus.mockClear();
		const latePromise = restoreFocusAfterTick([() => lazyTarget, focusTarget('workspace-main')], {
			registry,
			preventScroll: true
		});
		lazyTarget = lateEl.el;
		const lateResult = await latePromise;

		expect(lateResult).toBe(lateEl.el);
		expect(lateEl.focus).toHaveBeenCalledTimes(1);
		expect(lateEl.focus).toHaveBeenCalledWith({ preventScroll: true });
		expect(fallback.focus).not.toHaveBeenCalled();
	});

	it('supports keyed and unkeyed registration, multiple targets, DOM order, and cleanup', () => {
		const registry = createFocusRegistry();
		const turn1Primary = createMockElement({ disabled: true, docOrder: 1 });
		const turn1Edit = createMockElement({ docOrder: 2 });
		const turn2Primary = createMockElement({ docOrder: 3 });

		// Register out of DOM order to verify compareDocumentPosition sorting
		const detachTurn2 = registry.register(
			['simple-turn-primary', 'simple-turn-action'],
			turn2Primary.el,
			'turn-2'
		);
		const detachTurn1Primary = registry.register(
			['simple-turn-primary', 'simple-turn-action'],
			turn1Primary.el,
			'turn-1'
		);
		const detachTurn1Edit = registry.register('simple-turn-action', turn1Edit.el, 'turn-1');

		// Keyed lookup for turn-2 finds turn-2's primary button
		expect(registry.resolve('simple-turn-primary', 'turn-2')).toBe(turn2Primary.el);

		// Keyed lookup for turn-1 skips disabled primary and finds enabled edit action
		expect(registry.resolve('simple-turn-primary', 'turn-1')).toBeNull();
		expect(registry.resolve('simple-turn-action', 'turn-1')).toBe(turn1Edit.el);

		// Unkeyed lookup sorts in DOM order and skips disabled turn1Primary
		expect(focusFirst([focusTarget('simple-turn-action')], { registry })).toBe(turn1Edit.el);
		expect(turn1Edit.focus).toHaveBeenCalledTimes(1);

		// Detaching removes both keyed and unkeyed entries
		detachTurn1Edit();
		expect(registry.resolve('simple-turn-action', 'turn-1')).toBeNull();
		expect(registry.resolve('simple-turn-action')).toBe(turn2Primary.el);

		detachTurn1Primary();
		detachTurn2();
		expect(registry.resolveAll('simple-turn-primary')).toEqual([]);
		expect(registry.resolveAll('simple-turn-action')).toEqual([]);
	});

	it('cleans up elements automatically when the @attach teardown runs', () => {
		const registry = createFocusRegistry();
		const btn = createMockElement();

		const attachment = registry.attach('simple-model-pill');
		const cleanup = attachment(btn.el);

		expect(registry.resolve('simple-model-pill')).toBe(btn.el);
		if (typeof cleanup === 'function') {
			cleanup();
		}
		expect(registry.resolve('simple-model-pill')).toBeNull();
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

	it('handles missing registry and unfocusable candidates safely', async () => {
		const disconnected = createMockElement({ isConnected: false });
		expect(isFocusableElement(null)).toBe(false);
		expect(isFocusableElement(disconnected.el)).toBe(false);

		const result = await restoreFocusAfterTick([
			null,
			undefined,
			focusTarget('simple-main'),
			disconnected.el
		]);

		expect(result).toBeNull();
		expect(disconnected.focus).not.toHaveBeenCalled();
	});

	it('cancels superseded restoreFocusAfterTick calls per registry without blocking other registries', async () => {
		const sharedRegistry = createFocusRegistry();
		const separateRegistry = createFocusRegistry();

		const firstTarget = createMockElement();
		const secondTarget = createMockElement();
		const isolatedTarget = createMockElement();

		sharedRegistry.register('simple-turn-action', firstTarget.el, 't1');
		sharedRegistry.register('simple-turn-action', secondTarget.el, 't2');
		separateRegistry.register('workspace-main', isolatedTarget.el);

		const firstPromise = restoreFocusAfterTick([focusTarget('simple-turn-action', 't1')], {
			registry: sharedRegistry
		});
		const secondPromise = restoreFocusAfterTick([focusTarget('simple-turn-action', 't2')], {
			registry: sharedRegistry
		});
		const separatePromise = restoreFocusAfterTick([focusTarget('workspace-main')], {
			registry: separateRegistry
		});

		const [firstResult, secondResult, separateResult] = await Promise.all([
			firstPromise,
			secondPromise,
			separatePromise
		]);

		expect(firstResult).toBeNull();
		expect(firstTarget.focus).not.toHaveBeenCalled();
		expect(secondResult).toBe(secondTarget.el);
		expect(secondTarget.focus).toHaveBeenCalledTimes(1);
		expect(separateResult).toBe(isolatedTarget.el);
		expect(isolatedTarget.focus).toHaveBeenCalledTimes(1);
	});

	it('cancels superseded restoreFocusAfterTick calls using module fallback when no registry is given', async () => {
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
