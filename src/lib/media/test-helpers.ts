export async function pasteTestImage(
	width = 240,
	height = 120,
	name = 'equation.png'
): Promise<void> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, width, height);
	ctx.fillStyle = '#171614';
	ctx.fillRect(24, Math.round(height / 2) - 4, Math.max(40, width - 48), 8);
	const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
	const file = new File([blob], name, { type: 'image/png' });
	const dt = new DataTransfer();
	dt.items.add(file);
	window.dispatchEvent(
		new ClipboardEvent('paste', {
			clipboardData: dt,
			bubbles: true,
			cancelable: true
		})
	);
}
