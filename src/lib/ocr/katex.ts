export const KATEX_MAX_SIZE = 20;
export const KATEX_MAX_EXPAND = 1000;

export const KATEX_RENDER_OPTIONS = {
	displayMode: true,
	throwOnError: false,
	strict: 'ignore',
	trust: false,
	maxSize: KATEX_MAX_SIZE,
	maxExpand: KATEX_MAX_EXPAND
} as const;

type KatexModule = (typeof import('katex'))['default'];

let cachedKatex: KatexModule | null = null;
let katexLoadPromise: Promise<KatexModule> | null = null;

/**
 * Returns whether the lazily loaded KaTeX module is already initialized in memory.
 */
export function isKatexLoaded(): boolean {
	return cachedKatex !== null;
}

/**
 * Lazily loads the KaTeX runtime and stylesheet on first use and caches the module.
 */
export async function loadKatex(): Promise<KatexModule> {
	if (cachedKatex) return cachedKatex;
	if (!katexLoadPromise) {
		katexLoadPromise = Promise.all([import('katex'), import('katex/dist/katex.min.css')])
			.then(([mod]) => {
				cachedKatex = mod.default;
				return cachedKatex;
			})
			.catch((err) => {
				katexLoadPromise = null;
				throw err;
			});
	}
	return katexLoadPromise;
}

/**
 * Renders a LaTeX string synchronously when KaTeX is already cached.
 * Returns '' for empty input or null if KaTeX has not finished loading yet.
 */
export function renderKatexSync(source: string): string | null {
	const trimmed = source.trim();
	if (!trimmed) return '';
	if (!cachedKatex) return null;
	return cachedKatex.renderToString(trimmed, KATEX_RENDER_OPTIONS);
}

/**
 * Lazily loads KaTeX if needed and renders a LaTeX string to HTML in display mode
 * with bounded sizing, bounded macro expansion, and untrusted commands disabled.
 */
export async function renderKatex(source: string): Promise<string> {
	const trimmed = source.trim();
	if (!trimmed) return '';
	const katex = await loadKatex();
	return katex.renderToString(trimmed, KATEX_RENDER_OPTIONS);
}
