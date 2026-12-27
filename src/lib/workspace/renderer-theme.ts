export interface CachedCanvasTheme {
	resolvedTheme: 'light' | 'dark';
	bgColor: string;
	fgColor: string;
	dotColor: string;
	selectionStroke: string;
	selectionFill: string;
	imageBorderColor: string;
	captureRadiusPx: number;
	inkOverride: string | undefined;
}

function resolveCssColor(value: string, fallback: string): string {
	const trimmed = value.trim();
	if (
		!trimmed ||
		trimmed.startsWith('light-dark(') ||
		trimmed.startsWith('var(') ||
		trimmed.startsWith('color-mix(')
	) {
		return fallback;
	}
	return trimmed;
}

export class CanvasThemeCache {
	private cache = new WeakMap<HTMLCanvasElement, CachedCanvasTheme>();

	resolve(canvasEl: HTMLCanvasElement, resolvedTheme: 'light' | 'dark'): CachedCanvasTheme {
		const cached = this.cache.get(canvasEl);
		if (cached && cached.resolvedTheme === resolvedTheme) {
			return cached;
		}

		const isDark = resolvedTheme === 'dark';
		// Read typed @property <color> custom properties (Canvas2D cannot parse raw light-dark()/color-mix())
		const styles = getComputedStyle(canvasEl);
		const bgColor = styles.backgroundColor || (isDark ? '#1d1c1a' : '#f5f2ee');
		const fgColor = styles.color || (isDark ? '#e1dfdd' : '#171614');
		const dotColor = resolveCssColor(
			styles.getPropertyValue('--canvas-dot-color'),
			isDark ? 'rgba(193, 190, 184, 0.2)' : 'rgba(69, 67, 63, 0.24)'
		);
		const selectionStroke = resolveCssColor(
			styles.getPropertyValue('--canvas-selection-stroke'),
			isDark ? '#54c9e3' : '#00576b'
		);
		const selectionFill = resolveCssColor(
			styles.getPropertyValue('--canvas-selection-fill'),
			'rgba(109, 204, 224, 0.12)'
		);
		const imageBorderColor = resolveCssColor(
			styles.getPropertyValue('--canvas-image-border'),
			isDark ? 'rgba(232, 230, 226, 0.16)' : 'rgba(23, 22, 20, 0.14)'
		);
		const captureRadiusPx =
			parseFloat(styles.getPropertyValue('--md-sys-shape-corner-medium')) || 12;
		const inkOverride = isDark ? fgColor : undefined;

		const entry: CachedCanvasTheme = {
			resolvedTheme,
			bgColor,
			fgColor,
			dotColor,
			selectionStroke,
			selectionFill,
			imageBorderColor,
			captureRadiusPx,
			inkOverride
		};
		this.cache.set(canvasEl, entry);
		return entry;
	}

	reset(): void {
		this.cache = new WeakMap<HTMLCanvasElement, CachedCanvasTheme>();
	}

	dispose(): void {
		this.reset();
	}
}
