import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface OklchColor {
	l: number;
	c: number;
	h: number;
	alpha: number;
}

const TOKENS_CSS = readFileSync(resolve(import.meta.dirname, 'tokens.css'), 'utf-8');

/** Extract `--name: value;` declarations from the `:root` block. */
function parseRootTokens(css: string): Map<string, string> {
	const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/);
	if (!rootMatch) throw new Error('Could not locate :root block in tokens.css');
	const tokens = new Map<string, string>();
	const declRegex = /(--[\w-]+)\s*:\s*([^;]+);/g;
	for (const match of rootMatch[1].matchAll(declRegex)) {
		tokens.set(match[1], match[2].replace(/\s+/g, ' ').trim());
	}
	return tokens;
}

function resolveVar(name: string, tokens: Map<string, string>, mode: 'light' | 'dark'): string {
	const raw = tokens.get(name);
	if (!raw) throw new Error(`Missing CSS token: ${name}`);
	return resolveValue(raw, tokens, mode);
}

function resolveValue(value: string, tokens: Map<string, string>, mode: 'light' | 'dark'): string {
	let current = value.trim();

	// Resolve light-dark(a, b)
	const ldMatch = current.match(/^light-dark\((.+)\)$/);
	if (ldMatch) {
		const args = splitTopLevelArgs(ldMatch[1]);
		if (args.length !== 2) throw new Error(`Invalid light-dark() expression: ${current}`);
		current = mode === 'light' ? args[0].trim() : args[1].trim();
	}

	// Recursively inline var(--foo)
	return current.replace(/var\((--[\w-]+)\)/g, (_, ref: string) => resolveVar(ref, tokens, mode));
}

function splitTopLevelArgs(input: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < input.length; i++) {
		const ch = input[i];
		if (ch === '(') depth++;
		else if (ch === ')') depth--;
		else if (ch === ',' && depth === 0) {
			parts.push(input.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(input.slice(start));
	return parts;
}

function parseOklch(expr: string): OklchColor {
	const match = expr.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/);
	if (!match) throw new Error(`Expected oklch() color, got: ${expr}`);
	return {
		l: Number(match[1]),
		c: Number(match[2]),
		h: Number(match[3]),
		alpha: match[4] !== undefined ? Number(match[4]) : 1
	};
}

/** Convert OKLCH -> OKLab -> linear sRGB (Björn Ottosson). */
function oklchToLinearSrgb(color: OklchColor): [number, number, number] {
	const hRad = (color.h * Math.PI) / 180;
	const a = color.c * Math.cos(hRad);
	const b = color.c * Math.sin(hRad);

	const l_ = color.l + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = color.l - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = color.l - 0.0894841775 * a - 1.291485548 * b;

	const l = l_ * l_ * l_;
	const m = m_ * m_ * m_;
	const s = s_ * s_ * s_;

	const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
	const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
	const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
	return [r, g, bl];
}

function relativeLuminance(color: OklchColor): number {
	const [r, g, b] = oklchToLinearSrgb(color).map((ch) => Math.min(1, Math.max(0, ch)));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: OklchColor, bg: OklchColor): number {
	const l1 = relativeLuminance(fg);
	const l2 = relativeLuminance(bg);
	const lighter = Math.max(l1, l2);
	const darker = Math.min(l1, l2);
	return (lighter + 0.05) / (darker + 0.05);
}

function circularHueDistance(h1: number, h2: number): number {
	const diff = Math.abs(h1 - h2) % 360;
	return Math.min(diff, 360 - diff);
}

const tokens = parseRootTokens(TOKENS_CSS);
const MODES = ['light', 'dark'] as const;
const SEMANTIC_STATUSES = ['info', 'success', 'warning', 'danger', 'chain'] as const;

describe('color theory invariants (paper light + mid-dark graphite dark)', () => {
	it('keeps light canvas in warm matte paper luminance range (beats glare without pure-white harshness)', () => {
		const bg = parseOklch(resolveVar('--color-bg', tokens, 'light'));
		const subtle = parseOklch(resolveVar('--color-bg-subtle', tokens, 'light'));
		const muted = parseOklch(resolveVar('--color-bg-muted', tokens, 'light'));

		expect(bg.l).toBeGreaterThanOrEqual(0.94);
		expect(bg.l).toBeLessThanOrEqual(0.98);
		expect(subtle.l).toBeLessThan(1);
		expect(subtle.l).toBeGreaterThan(bg.l);
		expect(bg.l).toBeGreaterThan(muted.l);
	});

	it('keeps dark canvas in mid-dark graphite range (avoids mirror glare and halation)', () => {
		const shell = parseOklch(resolveVar('--color-shell', tokens, 'dark'));
		const bg = parseOklch(resolveVar('--color-bg', tokens, 'dark'));
		const subtle = parseOklch(resolveVar('--color-bg-subtle', tokens, 'dark'));
		const muted = parseOklch(resolveVar('--color-bg-muted', tokens, 'dark'));
		const fg = parseOklch(resolveVar('--color-fg', tokens, 'dark'));

		// Mid-dark graphite sweet spot: L 0.20–0.26
		expect(bg.l).toBeGreaterThanOrEqual(0.2);
		expect(bg.l).toBeLessThanOrEqual(0.26);

		// Monotonic elevation hierarchy: shell < bg < bg-subtle < bg-muted
		expect(shell.l).toBeLessThan(bg.l);
		expect(bg.l).toBeLessThan(subtle.l);
		expect(subtle.l).toBeLessThan(muted.l);

		// Anti-halation off-white foreground (not pure #fff)
		expect(fg.l).toBeGreaterThanOrEqual(0.88);
		expect(fg.l).toBeLessThanOrEqual(0.93);
	});

	it('keeps all neutral surfaces and text near-achromatic (C <= 0.01) to prevent simultaneous contrast distortion', () => {
		const neutralTokens = [
			'--color-shell',
			'--color-bg',
			'--color-bg-subtle',
			'--color-bg-muted',
			'--color-fg',
			'--color-fg-muted',
			'--color-fg-subtle',
			'--color-accent',
			'--color-accent-fg'
		];

		for (const mode of MODES) {
			for (const name of neutralTokens) {
				const color = parseOklch(resolveVar(name, tokens, mode));
				expect(color.c, `${mode} ${name} chroma`).toBeLessThanOrEqual(0.01);
			}
		}
	});

	it('meets WCAG 2.1 AAA for primary text/accent and AA for muted/subtle text in both themes', () => {
		for (const mode of MODES) {
			const bg = parseOklch(resolveVar('--color-bg', tokens, mode));
			const subtle = parseOklch(resolveVar('--color-bg-subtle', tokens, mode));
			const muted = parseOklch(resolveVar('--color-bg-muted', tokens, mode));
			const fg = parseOklch(resolveVar('--color-fg', tokens, mode));
			const fgMuted = parseOklch(resolveVar('--color-fg-muted', tokens, mode));
			const fgSubtle = parseOklch(resolveVar('--color-fg-subtle', tokens, mode));
			const accent = parseOklch(resolveVar('--color-accent', tokens, mode));
			const accentFg = parseOklch(resolveVar('--color-accent-fg', tokens, mode));

			// AAA (>= 7.0) for primary text and primary button contrast
			expect(contrastRatio(fg, bg), `${mode} fg on bg`).toBeGreaterThanOrEqual(7);
			expect(contrastRatio(fg, subtle), `${mode} fg on bg-subtle`).toBeGreaterThanOrEqual(7);
			expect(contrastRatio(fg, muted), `${mode} fg on bg-muted`).toBeGreaterThanOrEqual(7);
			expect(contrastRatio(accentFg, accent), `${mode} accent-fg on accent`).toBeGreaterThanOrEqual(
				7
			);

			// AA (>= 4.5) for secondary/subtle text
			expect(contrastRatio(fgMuted, bg), `${mode} fg-muted on bg`).toBeGreaterThanOrEqual(4.5);
			expect(
				contrastRatio(fgMuted, subtle),
				`${mode} fg-muted on bg-subtle`
			).toBeGreaterThanOrEqual(4.5);
			expect(contrastRatio(fgSubtle, bg), `${mode} fg-subtle on bg`).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('meets WCAG 2.2 AA (3:1) for control border tokens and off-state toggle thumb across surfaces in both themes', () => {
		for (const mode of MODES) {
			const bg = parseOklch(resolveVar('--color-bg', tokens, mode));
			const subtle = parseOklch(resolveVar('--color-bg-subtle', tokens, mode));
			const muted = parseOklch(resolveVar('--color-bg-muted', tokens, mode));
			const fgSubtle = parseOklch(resolveVar('--color-fg-subtle', tokens, mode));
			const borderControl = parseOklch(resolveVar('--color-border-control', tokens, mode));
			const borderControlStrong = parseOklch(
				resolveVar('--color-border-control-strong', tokens, mode)
			);

			expect(borderControl.c, `${mode} border-control chroma`).toBeLessThanOrEqual(0.01);
			expect(borderControlStrong.c, `${mode} border-control-strong chroma`).toBeLessThanOrEqual(
				0.01
			);

			for (const [surfaceName, surface] of [
				['bg', bg],
				['bg-subtle', subtle],
				['bg-muted', muted]
			] as const) {
				expect(
					contrastRatio(borderControl, surface),
					`${mode} border-control on ${surfaceName}`
				).toBeGreaterThanOrEqual(3);
				expect(
					contrastRatio(borderControlStrong, surface),
					`${mode} border-control-strong on ${surfaceName}`
				).toBeGreaterThanOrEqual(3);
			}

			// Off-state toggle thumb (--color-fg-subtle) on --color-bg-muted track
			expect(
				contrastRatio(fgSubtle, muted),
				`${mode} fg-subtle (toggle-thumb) on bg-muted`
			).toBeGreaterThanOrEqual(3);
		}
	});

	it('maps interactive control selectors to accessible border and toggle thumb tokens', () => {
		const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const expectations: Record<
			string,
			ReadonlyArray<readonly [selector: string, token: string]>
		> = {
			'components/ocr/OcrSettingsPanel.svelte': [
				['.model-radio-option', '--color-border-control'],
				['.model-radio-option:hover:not(.active)', '--color-border-control-strong'],
				['.segmented-group', '--color-border-control'],
				['.segmented-group:hover', '--color-border-control-strong'],
				['.flush-cache-btn', '--color-border-control'],
				['.flush-cache-btn:hover:not(:disabled)', '--color-border-control-strong'],
				['.toggle-switch', '--color-border-control'],
				['.toggle-switch:hover:not(.on)', '--color-border-control-strong'],
				['.toggle-thumb', '--color-fg-subtle']
			],
			'components/ui/ConfirmDialog.svelte': [
				['.confirm-cancel-btn', '--color-border-control'],
				['.confirm-cancel-btn:hover', '--color-border-control-strong']
			],
			'components/workspace/ToolRail.svelte': [
				['.mode-group', '--color-border-control'],
				['.size-group', '--color-border-control'],
				['.model-trigger:not(.active)', '--color-border-control'],
				['.model-trigger:not(.active):hover:not(:disabled)', '--color-border-control-strong']
			],
			'components/workspace/CanvasStage.svelte': [
				['.sample-dock-btn', '--color-border-control'],
				['.sample-dock-btn:hover:not(:disabled)', '--color-border-control-strong']
			],
			'components/simple/SimpleHeader.svelte': [
				['.canvas-link', '--color-border-control'],
				['.canvas-link:hover', '--color-border-control-strong'],
				['.model-pill', '--color-border-control'],
				['.model-pill:hover', '--color-border-control-strong']
			],
			'components/simple/SimpleFeed.svelte': [
				['.sample-card', '--color-border-control'],
				['.sample-card:hover', '--color-border-control-strong']
			],
			'components/simple/SimpleComposer.svelte': [
				['.composer-btn', '--color-border-control'],
				['.composer-btn:hover:not(:disabled)', '--color-border-control-strong']
			]
		};

		for (const [relPath, rules] of Object.entries(expectations)) {
			const style = (
				readFileSync(resolve(import.meta.dirname, '..', relPath), 'utf-8').match(
					/<style>([\s\S]*?)<\/style>/
				)?.[1] ?? ''
			).replace(/\/\*[\s\S]*?\*\//g, '');

			for (const [selector, token] of rules) {
				const ruleRe = new RegExp(
					`(?:^|[}\\n,])\\s*${escapeRe(selector)}\\s*(?:,[^{]*)?\\{([^}]*)\\}`,
					'g'
				);
				const decls = Array.from(style.matchAll(ruleRe), (m) => m[1]).join('\n');
				expect(decls, `${relPath} ${selector}`).toContain(`var(${token})`);
			}
		}
	});

	it('meets WCAG 2.1 AA for all semantic status colors on canvas, elevated, and subtle-tint surfaces', () => {
		for (const mode of MODES) {
			const bg = parseOklch(resolveVar('--color-bg', tokens, mode));
			const bgSubtle = parseOklch(resolveVar('--color-bg-subtle', tokens, mode));

			for (const status of SEMANTIC_STATUSES) {
				const fg = parseOklch(resolveVar(`--color-${status}`, tokens, mode));
				const tint = parseOklch(resolveVar(`--color-${status}-subtle`, tokens, mode));

				expect(contrastRatio(fg, bg), `${mode} ${status} on bg`).toBeGreaterThanOrEqual(4.5);
				expect(
					contrastRatio(fg, bgSubtle),
					`${mode} ${status} on bg-subtle`
				).toBeGreaterThanOrEqual(4.5);
				expect(
					contrastRatio(fg, tint),
					`${mode} ${status} on ${status}-subtle`
				).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it('separates semantic hues by >= 45deg, balances their perceptual lightness, and stays inside sRGB gamut', () => {
		for (const mode of MODES) {
			const resolved = SEMANTIC_STATUSES.map((status) => ({
				status,
				color: parseOklch(resolveVar(`--color-${status}`, tokens, mode))
			}));

			// Pairwise hue separation >= 45° so each tool/status is unmistakably distinct
			for (let i = 0; i < resolved.length; i++) {
				for (let j = i + 1; j < resolved.length; j++) {
					const dist = circularHueDistance(resolved[i].color.h, resolved[j].color.h);
					expect(
						dist,
						`${mode} hue distance ${resolved[i].status} vs ${resolved[j].status}`
					).toBeGreaterThanOrEqual(45);
				}
			}

			// Matched perceptual lightness (spread <= 0.08) so no single status dominates
			const lightnesses = resolved.map((r) => r.color.l);
			const spread = Math.max(...lightnesses) - Math.min(...lightnesses);
			expect(spread, `${mode} semantic lightness spread`).toBeLessThanOrEqual(0.08);

			// In-gamut sRGB check (small tolerance for floating-point matrix rounding)
			for (const { status, color } of resolved) {
				const [r, g, b] = oklchToLinearSrgb(color);
				for (const [channel, value] of [
					['r', r],
					['g', g],
					['b', b]
				] as const) {
					expect(value, `${mode} ${status} sRGB ${channel}`).toBeGreaterThanOrEqual(-0.005);
					expect(value, `${mode} ${status} sRGB ${channel}`).toBeLessThanOrEqual(1.005);
				}
			}
		}
	});
});
