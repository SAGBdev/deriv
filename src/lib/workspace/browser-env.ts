export function browserPrefersReducedMotion(): boolean {
	return (
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
	);
}

export function browserOpenImageFilePicker(
	onFileSelected: (file: File) => void,
	options?: { capture?: 'environment' | 'user' }
): void {
	if (typeof document === 'undefined') return;
	const input = document.createElement('input');
	input.type = 'file';
	input.accept = 'image/*';
	if (options?.capture) {
		input.capture = options.capture;
	}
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
