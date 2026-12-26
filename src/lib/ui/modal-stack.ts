const openModals: HTMLDialogElement[] = [];
const listeners = new Set<() => void>();

function notifyListeners(): void {
	for (const listener of listeners) {
		listener();
	}
}

function isDialogModal(dialog: HTMLDialogElement): boolean {
	try {
		return dialog.matches(':modal');
	} catch {
		return true;
	}
}

export function registerModalDialog(dialog: HTMLDialogElement): () => void {
	const existingIndex = openModals.indexOf(dialog);
	if (existingIndex !== -1) {
		openModals.splice(existingIndex, 1);
	}
	openModals.push(dialog);
	notifyListeners();

	return () => {
		const idx = openModals.indexOf(dialog);
		if (idx !== -1) {
			openModals.splice(idx, 1);
			notifyListeners();
		}
	};
}

export function subscribeModalStack(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function getTopOpenModalDialog(): HTMLDialogElement | null {
	for (let i = openModals.length - 1; i >= 0; i--) {
		const dialog = openModals[i];
		if (dialog.isConnected && dialog.open && isDialogModal(dialog)) {
			return dialog;
		}
	}

	if (typeof document === 'undefined') return null;

	const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
	for (let i = dialogs.length - 1; i >= 0; i--) {
		const dialog = dialogs[i];
		if (dialog.isConnected && dialog.open) {
			return dialog;
		}
	}

	return null;
}
