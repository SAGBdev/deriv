function isImageItem(item: DataTransferItem): boolean {
	return item.kind === 'file' && item.type.startsWith('image/');
}

export function isTypingTarget(target: EventTarget | null): boolean {
	if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
	const tag = target.tagName;
	return tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || target.isContentEditable;
}

export function hasImageTransfer(dataTransfer: DataTransfer | null): boolean {
	if (!dataTransfer) return false;
	return (
		Array.from(dataTransfer.items ?? []).some(isImageItem) ||
		Array.from(dataTransfer.files ?? []).some((file) => file.type.startsWith('image/'))
	);
}

export function extractImageFile(dataTransfer: DataTransfer | null): File | null {
	if (!dataTransfer) return null;
	if (dataTransfer.items) {
		for (const item of dataTransfer.items) {
			if (isImageItem(item)) {
				const file = item.getAsFile();
				if (file) return file;
			}
		}
	}
	if (dataTransfer.files) {
		for (const file of dataTransfer.files) {
			if (file.type.startsWith('image/')) {
				return file;
			}
		}
	}
	return null;
}

export interface MediaIngestionOptions {
	onImage: (file: File, event: ClipboardEvent | DragEvent) => void;
	onDragStateChange?: (isDragging: boolean) => void;
	onUnhandledPaste?: (event: ClipboardEvent) => void;
	trackDragDepth?: boolean;
	preventDefaultOnEmptyDrop?: boolean;
}

export interface MediaIngestionHandlers {
	handlePaste: (event: ClipboardEvent) => void;
	handleDragEnter: (event: DragEvent) => void;
	handleDragOver: (event: DragEvent) => void;
	handleDragLeave: (event: DragEvent) => void;
	handleDrop: (event: DragEvent) => void;
	resetDrag: () => void;
}

export function createMediaIngestionHandlers(
	options: MediaIngestionOptions
): MediaIngestionHandlers {
	const trackDragDepth = options.trackDragDepth ?? false;
	const preventDefaultOnEmptyDrop = options.preventDefaultOnEmptyDrop ?? false;
	let dragDepth = 0;

	function resetDrag(): void {
		dragDepth = 0;
		options.onDragStateChange?.(false);
	}

	function handlePaste(event: ClipboardEvent): void {
		if (isTypingTarget(event.target)) return;
		const file = extractImageFile(event.clipboardData);
		if (file) {
			event.preventDefault();
			options.onImage(file, event);
			return;
		}
		options.onUnhandledPaste?.(event);
	}

	function handleDragEnter(event: DragEvent): void {
		if (!hasImageTransfer(event.dataTransfer)) return;
		event.preventDefault();
		if (trackDragDepth) {
			dragDepth += 1;
		}
		options.onDragStateChange?.(true);
	}

	function handleDragOver(event: DragEvent): void {
		if (!hasImageTransfer(event.dataTransfer)) return;
		event.preventDefault();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = 'copy';
		}
		options.onDragStateChange?.(true);
	}

	function handleDragLeave(event: DragEvent): void {
		if (trackDragDepth) {
			dragDepth = Math.max(0, dragDepth - 1);
			if (dragDepth === 0) {
				options.onDragStateChange?.(false);
			}
			return;
		}
		const currentTarget = event.currentTarget;
		if (
			typeof HTMLElement !== 'undefined' &&
			typeof Node !== 'undefined' &&
			currentTarget instanceof HTMLElement &&
			event.relatedTarget instanceof Node &&
			currentTarget.contains(event.relatedTarget)
		) {
			return;
		}
		options.onDragStateChange?.(false);
	}

	function handleDrop(event: DragEvent): void {
		dragDepth = 0;
		options.onDragStateChange?.(false);
		if (preventDefaultOnEmptyDrop) {
			event.preventDefault();
		}
		const file = extractImageFile(event.dataTransfer);
		if (!file) return;
		if (!preventDefaultOnEmptyDrop) {
			event.preventDefault();
		}
		options.onImage(file, event);
	}

	return {
		handlePaste,
		handleDragEnter,
		handleDragOver,
		handleDragLeave,
		handleDrop,
		resetDrag
	};
}
