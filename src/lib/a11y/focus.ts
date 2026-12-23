import { tick } from 'svelte';
import type { FocusRegistry, FocusTargetRef } from './focus-registry.ts';

function isFocusTargetRef(value: unknown): value is FocusTargetRef {
	return (
		typeof value === 'object' &&
		value !== null &&
		'target' in value &&
		typeof (value as { target?: unknown }).target === 'string'
	);
}

export type FocusCandidate =
	HTMLElement | null | undefined | FocusTargetRef | (() => HTMLElement | null | undefined);

export interface RestoreFocusOptions extends FocusOptions {
	registry?: FocusRegistry | null;
}

function isHiddenByStyle(el: HTMLElement): boolean {
	if (el.hidden) return true;
	if (typeof el.closest === 'function' && el.closest('[hidden], [inert]') !== null) {
		return true;
	}
	if (typeof el.checkVisibility === 'function') {
		return !el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
	}
	if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
		const style = window.getComputedStyle(el);
		if (
			style.display === 'none' ||
			style.visibility === 'hidden' ||
			style.visibility === 'collapse'
		) {
			return true;
		}
	}
	if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) {
		return true;
	}
	return false;
}

export function isFocusableElement(value: unknown): value is HTMLElement {
	if (!value || typeof value !== 'object') return false;
	const el = value as HTMLElement & { disabled?: boolean; type?: string };
	if (!el.isConnected || typeof el.focus !== 'function') return false;
	if (el.disabled || (typeof el.hasAttribute === 'function' && el.hasAttribute('disabled'))) {
		return false;
	}
	if (el.tagName?.toUpperCase() === 'INPUT' && el.type === 'hidden') {
		return false;
	}
	if (isHiddenByStyle(el)) return false;

	const hasExplicitTabIndex = typeof el.hasAttribute === 'function' && el.hasAttribute('tabindex');
	if (typeof el.tabIndex === 'number' && el.tabIndex >= 0) {
		return true;
	}
	return hasExplicitTabIndex;
}

/** Returns the currently focused element if it is a focusable element other than `document.body`. */
export function activeFocusableElement(): HTMLElement | null {
	if (typeof document === 'undefined') return null;
	const active = document.activeElement;
	if (!active || active === document.body) return null;
	return isFocusableElement(active) ? active : null;
}

export function resolveFocusCandidate(
	candidate: FocusCandidate,
	registry?: FocusRegistry | null
): HTMLElement | null {
	if (!candidate) return null;
	if (isFocusTargetRef(candidate)) {
		return registry ? registry.resolve(candidate.target, candidate.key) : null;
	}
	if (typeof candidate === 'function') {
		return candidate() ?? null;
	}
	return candidate;
}

export function focusFirst(
	candidates: readonly FocusCandidate[],
	options?: RestoreFocusOptions
): HTMLElement | null {
	const registry = options?.registry;
	const focusOptions =
		options && 'registry' in options
			? {
					...(options.preventScroll !== undefined ? { preventScroll: options.preventScroll } : {}),
					...('focusVisible' in options && options.focusVisible !== undefined
						? { focusVisible: options.focusVisible }
						: {})
				}
			: options;
	const hasFocusOptions = focusOptions && Object.keys(focusOptions).length > 0;
	for (const candidate of candidates) {
		if (isFocusTargetRef(candidate)) {
			if (!registry) continue;
			for (const el of registry.resolveAll(candidate.target, candidate.key)) {
				if (isFocusableElement(el)) {
					if (hasFocusOptions) {
						el.focus(focusOptions);
					} else {
						el.focus();
					}
					return el;
				}
			}
			continue;
		}
		const el = resolveFocusCandidate(candidate, registry);
		if (isFocusableElement(el)) {
			if (hasFocusOptions) {
				el.focus(focusOptions);
			} else {
				el.focus();
			}
			return el;
		}
	}
	return null;
}

let focusRestoreToken = 0;

export async function restoreFocusAfterTick(
	candidates: readonly FocusCandidate[],
	options?: RestoreFocusOptions
): Promise<HTMLElement | null> {
	const registry = options?.registry;
	const token = registry ? registry.nextToken() : ++focusRestoreToken;
	await tick();
	if (registry ? !registry.isCurrentToken(token) : token !== focusRestoreToken) return null;
	return focusFirst(candidates, options);
}
