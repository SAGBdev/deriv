import { tick } from 'svelte';

export type FocusCandidate =
	HTMLElement | null | undefined | string | (() => HTMLElement | null | undefined);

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

export function resolveFocusCandidate(candidate: FocusCandidate): HTMLElement | null {
	if (!candidate) return null;
	if (typeof candidate === 'string') {
		if (typeof document === 'undefined') return null;
		return document.querySelector<HTMLElement>(candidate);
	}
	if (typeof candidate === 'function') {
		return candidate() ?? null;
	}
	return candidate;
}

export function focusFirst(
	candidates: readonly FocusCandidate[],
	options?: FocusOptions
): HTMLElement | null {
	for (const candidate of candidates) {
		const el = resolveFocusCandidate(candidate);
		if (isFocusableElement(el)) {
			el.focus(options);
			return el;
		}
	}
	return null;
}

let focusRestoreToken = 0;

export async function restoreFocusAfterTick(
	candidates: readonly FocusCandidate[],
	options?: FocusOptions
): Promise<HTMLElement | null> {
	const token = ++focusRestoreToken;
	await tick();
	if (token !== focusRestoreToken) return null;
	return focusFirst(candidates, options);
}
