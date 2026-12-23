import { flushSync } from 'svelte';

export function browserPrefersReducedMotion(): boolean {
	return (
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
	);
}

export function browserRunViewTransition(
	apply: () => void,
	onBeforeStart: () => void,
	onFinished: () => void
): void {
	if (
		!browserPrefersReducedMotion() &&
		typeof document !== 'undefined' &&
		typeof document.startViewTransition === 'function'
	) {
		flushSync(onBeforeStart);
		const transition = document.startViewTransition(() => {
			flushSync(apply);
		});
		void transition.finished.finally(onFinished);
	} else {
		apply();
	}
}

export function browserOpenImageFilePicker(onFileSelected: (file: File) => void): void {
	if (typeof document === 'undefined') return;
	const input = document.createElement('input');
	input.type = 'file';
	input.accept = 'image/*';
	input.onchange = () => {
		const file = input.files?.[0];
		if (file && file.type.startsWith('image/')) {
			onFileSelected(file);
		}
	};
	input.click();
}

export function browserHasOpenNativeDialog(): boolean {
	return typeof document !== 'undefined' && document.querySelector('dialog[open]') !== null;
}

export function browserHasTextSelection(): boolean {
	return typeof window !== 'undefined' && Boolean(window.getSelection()?.toString());
}

export function browserWriteClipboardText(text: string): Promise<void> {
	return navigator.clipboard.writeText(text);
}
