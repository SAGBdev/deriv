import { getContext, setContext } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import { isFocusableElement } from './focus.ts';

export type FocusTargetId =
	| 'workspace-main'
	| 'workspace-canvas'
	| 'capture-drag-handle'
	| 'image-drag-handle'
	| 'capture-toggle'
	| 'capture-toggle-selected'
	| 'capture-move-up'
	| 'capture-move-down'
	| 'draft-primary'
	| 'mode-guide-action'
	| 'inspector-outline-tab'
	| 'inspector-tab-active'
	| 'inspector-tab'
	| 'inspector-reopen'
	| 'simple-main'
	| 'simple-composer-btn'
	| 'simple-model-pill'
	| 'simple-turn-running-action'
	| 'simple-turn-primary'
	| 'simple-turn-action'
	| 'simple-turn-thumb';

export interface FocusTargetRef {
	readonly target: FocusTargetId;
	readonly key?: string;
}

export interface FocusRegistry {
	register(
		target: FocusTargetId | readonly FocusTargetId[],
		element: HTMLElement,
		key?: string
	): () => void;
	attach(target: FocusTargetId | readonly FocusTargetId[], key?: string): Attachment<HTMLElement>;
	resolveAll(target: FocusTargetId, key?: string): HTMLElement[];
	resolve(target: FocusTargetId, key?: string): HTMLElement | null;
	nextToken(): number;
	isCurrentToken(token: number): boolean;
}

export const FOCUS_REGISTRY_CONTEXT_KEY = Symbol('deriv:focus-registry');

export function focusTarget(target: FocusTargetId, key?: string): FocusTargetRef {
	return key === undefined ? { target } : { target, key };
}

function addToSet(
	map: Map<FocusTargetId, Set<HTMLElement>>,
	target: FocusTargetId,
	el: HTMLElement
) {
	let set = map.get(target);
	if (!set) {
		set = new Set();
		map.set(target, set);
	}
	set.add(el);
}

function removeFromSet(
	map: Map<FocusTargetId, Set<HTMLElement>>,
	target: FocusTargetId,
	el: HTMLElement
) {
	const set = map.get(target);
	if (!set) return;
	set.delete(el);
	if (set.size === 0) {
		map.delete(target);
	}
}

function addToKeyedSet(
	map: Map<FocusTargetId, Map<string, Set<HTMLElement>>>,
	target: FocusTargetId,
	key: string,
	el: HTMLElement
) {
	let byKey = map.get(target);
	if (!byKey) {
		byKey = new Map();
		map.set(target, byKey);
	}
	let set = byKey.get(key);
	if (!set) {
		set = new Set();
		byKey.set(key, set);
	}
	set.add(el);
}

function removeFromKeyedSet(
	map: Map<FocusTargetId, Map<string, Set<HTMLElement>>>,
	target: FocusTargetId,
	key: string,
	el: HTMLElement
) {
	const byKey = map.get(target);
	if (!byKey) return;
	const set = byKey.get(key);
	if (!set) return;
	set.delete(el);
	if (set.size === 0) {
		byKey.delete(key);
		if (byKey.size === 0) {
			map.delete(target);
		}
	}
}

function sortByDocumentOrder(elements: HTMLElement[]): HTMLElement[] {
	if (elements.length <= 1) return elements;
	return elements.sort((a, b) => {
		if (a === b) return 0;
		if (typeof a.compareDocumentPosition !== 'function') return 0;
		const pos = a.compareDocumentPosition(b);
		// DOCUMENT_POSITION_FOLLOWING (4): a precedes b in document order
		if (pos & 4) return -1;
		// DOCUMENT_POSITION_PRECEDING (2): b precedes a in document order
		if (pos & 2) return 1;
		return 0;
	});
}

export function createFocusRegistry(): FocusRegistry {
	const unkeyed = new Map<FocusTargetId, Set<HTMLElement>>();
	const keyed = new Map<FocusTargetId, Map<string, Set<HTMLElement>>>();
	let restoreToken = 0;

	const register: FocusRegistry['register'] = (target, element, key) => {
		const targets: readonly FocusTargetId[] = typeof target === 'string' ? [target] : target;
		for (const id of targets) {
			addToSet(unkeyed, id, element);
			if (key !== undefined) {
				addToKeyedSet(keyed, id, key, element);
			}
		}
		return () => {
			for (const id of targets) {
				removeFromSet(unkeyed, id, element);
				if (key !== undefined) {
					removeFromKeyedSet(keyed, id, key, element);
				}
			}
		};
	};

	const attach: FocusRegistry['attach'] = (target, key) => {
		return (element: HTMLElement) => register(target, element, key);
	};

	const resolveAll: FocusRegistry['resolveAll'] = (target, key) => {
		const set = key === undefined ? unkeyed.get(target) : keyed.get(target)?.get(key);
		if (!set || set.size === 0) return [];
		return sortByDocumentOrder([...set]);
	};

	const resolve: FocusRegistry['resolve'] = (target, key) => {
		for (const el of resolveAll(target, key)) {
			if (isFocusableElement(el)) return el;
		}
		return null;
	};

	return {
		register,
		attach,
		resolveAll,
		resolve,
		nextToken: () => ++restoreToken,
		isCurrentToken: (token) => token === restoreToken
	};
}

export function provideFocusRegistry(): FocusRegistry {
	const registry = createFocusRegistry();
	setContext(FOCUS_REGISTRY_CONTEXT_KEY, registry);
	return registry;
}

export function useFocusRegistry(): FocusRegistry | undefined {
	return getContext<FocusRegistry | undefined>(FOCUS_REGISTRY_CONTEXT_KEY);
}
