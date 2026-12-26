import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface OklchColor {
	l: number;
	c: number;
	h: number;
	alpha: number;
}

const STYLES_DIR = import.meta.dirname;
const SRC_DIR = resolve(STYLES_DIR, '..', '..');
const TOKENS_CSS = readFileSync(resolve(STYLES_DIR, 'tokens.css'), 'utf-8');
const PRIMITIVES_CSS = readFileSync(resolve(STYLES_DIR, 'primitives.css'), 'utf-8');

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

function collectSourceFiles(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...collectSourceFiles(fullPath));
		} else if (/\.(svelte|css|ts|js|html)$/.test(entry.name) && !entry.name.endsWith('.spec.ts')) {
			out.push(fullPath);
		}
	}
	return out;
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
const SEMANTIC_STATUSES = ['secondary', 'success', 'warning', 'error'] as const;
const SURFACES = [
	'--md-sys-color-surface-dim',
	'--md-sys-color-surface',
	'--md-sys-color-surface-container-lowest',
	'--md-sys-color-surface-container-low',
	'--md-sys-color-surface-container',
	'--md-sys-color-surface-container-high',
	'--md-sys-color-surface-container-highest'
] as const;

describe('color theory invariants (paper light + mid-dark graphite dark)', () => {
	it('keeps light canvas in warm matte paper luminance range (beats glare without pure-white harshness)', () => {
		const surface = parseOklch(resolveVar('--md-sys-color-surface', tokens, 'light'));
		const lowest = parseOklch(
			resolveVar('--md-sys-color-surface-container-lowest', tokens, 'light')
		);
		const low = parseOklch(resolveVar('--md-sys-color-surface-container-low', tokens, 'light'));
		const container = parseOklch(resolveVar('--md-sys-color-surface-container', tokens, 'light'));
		const high = parseOklch(resolveVar('--md-sys-color-surface-container-high', tokens, 'light'));
		const highest = parseOklch(
			resolveVar('--md-sys-color-surface-container-highest', tokens, 'light')
		);

		expect(surface.l).toBeGreaterThanOrEqual(0.94);
		expect(surface.l).toBeLessThanOrEqual(0.98);
		expect(lowest.l).toBeLessThan(1);
		expect(lowest.l).toBeGreaterThan(low.l);
		expect(low.l).toBeGreaterThan(surface.l);
		expect(surface.l).toBeGreaterThan(container.l);
		expect(container.l).toBeGreaterThan(high.l);
		expect(high.l).toBeGreaterThan(highest.l);
	});

	it('keeps dark canvas in mid-dark graphite range (avoids mirror glare and halation)', () => {
		const lowest = parseOklch(
			resolveVar('--md-sys-color-surface-container-lowest', tokens, 'dark')
		);
		const dim = parseOklch(resolveVar('--md-sys-color-surface-dim', tokens, 'dark'));
		const low = parseOklch(resolveVar('--md-sys-color-surface-container-low', tokens, 'dark'));
		const surface = parseOklch(resolveVar('--md-sys-color-surface', tokens, 'dark'));
		const container = parseOklch(resolveVar('--md-sys-color-surface-container', tokens, 'dark'));
		const high = parseOklch(resolveVar('--md-sys-color-surface-container-high', tokens, 'dark'));
		const highest = parseOklch(
			resolveVar('--md-sys-color-surface-container-highest', tokens, 'dark')
		);
		const onSurface = parseOklch(resolveVar('--md-sys-color-on-surface', tokens, 'dark'));

		// Mid-dark graphite sweet spot: L 0.20–0.26
		expect(surface.l).toBeGreaterThanOrEqual(0.2);
		expect(surface.l).toBeLessThanOrEqual(0.26);

		// Monotonic tonal elevation hierarchy
		expect(lowest.l).toBeLessThan(dim.l);
		expect(dim.l).toBeLessThan(low.l);
		expect(low.l).toBeLessThan(surface.l);
		expect(surface.l).toBeLessThan(container.l);
		expect(container.l).toBeLessThan(high.l);
		expect(high.l).toBeLessThan(highest.l);

		// Anti-halation off-white foreground (not pure #fff)
		expect(onSurface.l).toBeGreaterThanOrEqual(0.88);
		expect(onSurface.l).toBeLessThanOrEqual(0.93);
	});

	it('keeps all neutral surfaces and text near-achromatic (C <= 0.01) to prevent simultaneous contrast distortion', () => {
		const neutralTokens = [
			...SURFACES,
			'--md-sys-color-on-surface',
			'--md-sys-color-on-surface-variant',
			'--md-sys-color-on-surface-subtle',
			'--md-sys-color-primary',
			'--md-sys-color-on-primary',
			'--md-sys-color-primary-container',
			'--md-sys-color-inverse-surface',
			'--md-sys-color-inverse-on-surface'
		];

		for (const mode of MODES) {
			for (const name of neutralTokens) {
				const color = parseOklch(resolveVar(name, tokens, mode));
				expect(color.c, `${mode} ${name} chroma`).toBeLessThanOrEqual(0.01);
			}
		}
	});

	it('meets WCAG 2.1 AAA for primary text/accent and AA for secondary/subtle text across all canonical surfaces', () => {
		for (const mode of MODES) {
			const onSurface = parseOklch(resolveVar('--md-sys-color-on-surface', tokens, mode));
			const onSurfaceVariant = parseOklch(
				resolveVar('--md-sys-color-on-surface-variant', tokens, mode)
			);
			const onSurfaceSubtle = parseOklch(
				resolveVar('--md-sys-color-on-surface-subtle', tokens, mode)
			);
			const primary = parseOklch(resolveVar('--md-sys-color-primary', tokens, mode));
			const onPrimary = parseOklch(resolveVar('--md-sys-color-on-primary', tokens, mode));
			const inverseSurface = parseOklch(resolveVar('--md-sys-color-inverse-surface', tokens, mode));
			const inverseOnSurface = parseOklch(
				resolveVar('--md-sys-color-inverse-on-surface', tokens, mode)
			);

			// AAA (>= 7.0) for primary button and inverse toast contrast
			expect(
				contrastRatio(onPrimary, primary),
				`${mode} on-primary on primary`
			).toBeGreaterThanOrEqual(7);
			expect(
				contrastRatio(inverseOnSurface, inverseSurface),
				`${mode} inverse-on-surface on inverse-surface`
			).toBeGreaterThanOrEqual(7);

			for (const surfaceName of SURFACES) {
				const surface = parseOklch(resolveVar(surfaceName, tokens, mode));
				expect(
					contrastRatio(onSurface, surface),
					`${mode} on-surface on ${surfaceName}`
				).toBeGreaterThanOrEqual(7);
				expect(
					contrastRatio(onSurfaceVariant, surface),
					`${mode} on-surface-variant on ${surfaceName}`
				).toBeGreaterThanOrEqual(4.5);
				expect(
					contrastRatio(onSurfaceSubtle, surface),
					`${mode} on-surface-subtle on ${surfaceName}`
				).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it('meets WCAG 2.2 AA (3:1) for outline tokens and off-state toggle thumb across all canonical surfaces', () => {
		for (const mode of MODES) {
			const high = parseOklch(resolveVar('--md-sys-color-surface-container-high', tokens, mode));
			const onSurfaceSubtle = parseOklch(
				resolveVar('--md-sys-color-on-surface-subtle', tokens, mode)
			);
			const outline = parseOklch(resolveVar('--md-sys-color-outline', tokens, mode));
			const outlineStrong = parseOklch(resolveVar('--md-sys-color-outline-strong', tokens, mode));

			expect(outline.c, `${mode} outline chroma`).toBeLessThanOrEqual(0.01);
			expect(outlineStrong.c, `${mode} outline-strong chroma`).toBeLessThanOrEqual(0.01);

			for (const surfaceName of SURFACES) {
				const surface = parseOklch(resolveVar(surfaceName, tokens, mode));
				expect(
					contrastRatio(outline, surface),
					`${mode} outline on ${surfaceName}`
				).toBeGreaterThanOrEqual(3);
				expect(
					contrastRatio(outlineStrong, surface),
					`${mode} outline-strong on ${surfaceName}`
				).toBeGreaterThanOrEqual(3);
			}

			// Off-state toggle thumb (--md-sys-color-on-surface-subtle) on --md-sys-color-surface-container-high track
			expect(
				contrastRatio(onSurfaceSubtle, high),
				`${mode} on-surface-subtle (toggle-thumb) on surface-container-high`
			).toBeGreaterThanOrEqual(3);
		}
	});

	it('maps interactive control selectors to accessible outline and toggle thumb tokens', () => {
		const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const checkRules = (
			label: string,
			css: string,
			rules: ReadonlyArray<readonly [selector: string, token: string]>
		) => {
			const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
			for (const [selector, token] of rules) {
				const ruleRe = new RegExp(
					`(?:^|[}\\n,])\\s*${escapeRe(selector)}\\s*(?:,[^{]*)?\\{([^}]*)\\}`,
					'g'
				);
				const decls = Array.from(clean.matchAll(ruleRe), (m) => m[1]).join('\n');
				expect(decls, `${label} ${selector}`).toContain(`var(${token})`);
			}
		};

		// Shared UI primitives enforce WCAG 2.2 AA outline tokens globally
		checkRules('styles/primitives.css', PRIMITIVES_CSS, [
			['.ui-btn', '--md-sys-color-outline'],
			['.ui-btn:hover:not(:disabled)', '--md-sys-color-outline-strong'],
			['.ui-inline-btn', '--md-sys-color-outline'],
			[
				".ui-inline-btn:hover:not(:disabled, [aria-disabled='true'])",
				'--md-sys-color-outline-strong'
			],
			[
				".ui-inline-done-btn:hover:not(:disabled, [aria-disabled='true'])",
				'--md-sys-color-outline-strong'
			],
			['.ui-input', '--md-sys-color-outline'],
			['.ui-input:hover', '--md-sys-color-outline-strong'],
			['.ui-segmented', '--md-sys-color-outline'],
			['.ui-segmented:hover', '--md-sys-color-outline-strong']
		]);

		// Placeholders use --md-sys-color-on-surface-subtle at full opacity (Firefox defaults to 0.54)
		const cleanPrimitives = PRIMITIVES_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
		const baseLayer = cleanPrimitives.match(/@layer\s+base\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
		const componentsLayer =
			cleanPrimitives.match(/@layer\s+components\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
		const basePlaceholderRule =
			baseLayer.match(/input::placeholder\s*,\s*textarea::placeholder\s*\{([^}]*)\}/)?.[1] ?? '';
		const uiInputPlaceholderRule =
			componentsLayer.match(/\.ui-input::placeholder\s*\{([^}]*)\}/)?.[1] ?? '';

		expect(basePlaceholderRule, '@layer base input/textarea::placeholder color').toContain(
			'color: var(--md-sys-color-on-surface-subtle)'
		);
		expect(basePlaceholderRule, '@layer base input/textarea::placeholder opacity').toMatch(
			/opacity\s*:\s*1\b/
		);
		expect(uiInputPlaceholderRule, '@layer components .ui-input::placeholder color').toContain(
			'color: var(--md-sys-color-on-surface-subtle)'
		);
		expect(uiInputPlaceholderRule, '@layer components .ui-input::placeholder opacity').toMatch(
			/opacity\s*:\s*1\b/
		);

		const expectations: Record<
			string,
			ReadonlyArray<readonly [selector: string, token: string]>
		> = {
			'components/ocr/OcrSettingsPanel.svelte': [
				['.model-radio-option', '--md-sys-color-outline'],
				['.model-radio-option:hover:not(.active)', '--md-sys-color-outline-strong']
			],
			'components/workspace/CaptureTabBar.svelte': [
				['.capture-tab', '--md-sys-color-outline'],
				['.capture-tab:hover:not(.selected, .error)', '--md-sys-color-outline-strong']
			],
			'components/workspace/ImageTabBar.svelte': [
				['.image-tab', '--md-sys-color-outline'],
				['.image-tab:hover:not(.selected)', '--md-sys-color-outline-strong']
			],
			'components/workspace/DraftCaptureControls.svelte': [
				['.inline-primary-btn', '--md-sys-color-secondary']
			],
			'components/workspace/InspectorPanel.svelte': [
				['.outline-item', '--md-sys-color-outline'],
				['.outline-item:hover', '--md-sys-color-outline-strong'],
				['.toggle-switch', '--md-sys-color-outline'],
				['.toggle-switch:hover:not(.on)', '--md-sys-color-outline-strong'],
				['.toggle-thumb', '--md-sys-color-on-surface-subtle']
			],
			'components/workspace/ToolRail.svelte': [
				['.mode-group', '--md-sys-color-outline'],
				['.size-group', '--md-sys-color-outline'],
				['.model-trigger:not(.active)', '--md-sys-color-outline'],
				['.model-trigger:not(.active):hover:not(:disabled)', '--md-sys-color-outline-strong']
			],
			'components/simple/SimpleFeed.svelte': [
				['.sample-card', '--md-sys-color-outline'],
				['.sample-card:hover:not(:disabled)', '--md-sys-color-outline-strong']
			],
			'components/simple/SimpleTurnCard.svelte': [
				['.thumb-btn', '--md-sys-color-outline'],
				['.thumb-btn:hover', '--md-sys-color-outline-strong'],
				['.action-btn.copied', '--md-sys-color-success'],
				['.action-btn.danger:hover:not(:disabled)', '--md-sys-color-error']
			]
		};

		for (const [relPath, rules] of Object.entries(expectations)) {
			const style =
				readFileSync(resolve(import.meta.dirname, '..', relPath), 'utf-8').match(
					/<style>([\s\S]*?)<\/style>/
				)?.[1] ?? '';
			checkRules(relPath, style, rules);
		}

		// Verify .capture-tab renders at full opacity at rest so outline/icon contrast stays >= 3:1
		const captureTabStyle =
			readFileSync(
				resolve(import.meta.dirname, '..', 'components/workspace/CaptureTabBar.svelte'),
				'utf-8'
			).match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
		const captureTabRule = captureTabStyle.match(/\.capture-tab\s*\{([^}]*)\}/)?.[1] ?? '';
		expect(captureTabRule, 'CaptureTabBar .capture-tab resting opacity').toMatch(
			/opacity\s*:\s*1\b/
		);

		// Verify controls migrated to .ui-btn still carry the primitive class and don't downgrade borders
		const migratedToUiBtn: Record<string, readonly string[]> = {
			'components/ocr/OcrSettingsPanel.svelte': ['flush-cache-btn'],
			'components/ui/ConfirmDialog.svelte': ['confirm-cancel-btn'],
			'components/workspace/CanvasStage.svelte': ['sample-dock-btn'],
			'components/workspace/CapturePopover.svelte': ['model-rerun-btn'],
			'components/workspace/CaptureTabBar.svelte': ['inline-done-btn'],
			'components/workspace/DraftCaptureControls.svelte': ['inline-done-btn', 'inline-primary-btn'],
			'components/workspace/ImageTabBar.svelte': ['inline-done-btn'],
			'components/workspace/InspectorPanel.svelte': ['inspector-reopen'],
			'components/simple/SimpleHeader.svelte': ['canvas-link', 'model-pill'],
			'components/simple/SimpleComposer.svelte': ['composer-btn'],
			'components/simple/SimpleCropModal.svelte': ['reset-btn', 'secondary-btn'],
			'components/simple/SimpleTurnCard.svelte': ['action-btn']
		};

		for (const [relPath, classes] of Object.entries(migratedToUiBtn)) {
			const source = readFileSync(resolve(import.meta.dirname, '..', relPath), 'utf-8');
			const template = source.replace(/<style>[\s\S]*?<\/style>/g, '');
			const cleanStyle = (source.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '').replace(
				/\/\*[\s\S]*?\*\//g,
				''
			);
			for (const cls of classes) {
				const classAttrs = Array.from(
					template.matchAll(/class=(?:"([^"]*)"|\{\[([\s\S]*?)\]\})/g),
					(m) => m[1] ?? m[2]
				);
				const hasUiBtn = classAttrs.some((attr) => {
					const hasPrimitive = /\bui-btn\b/.test(attr);
					const hasClass = new RegExp(`\\b${escapeRe(cls)}\\b`).test(attr);
					return hasPrimitive && hasClass;
				});
				expect(hasUiBtn, `${relPath} .${cls} uses .ui-btn`).toBe(true);

				const restDecls = Array.from(
					cleanStyle.matchAll(
						new RegExp(`(?:^|[}\\n,])\\s*\\.${escapeRe(cls)}\\s*(?:,[^{]*)?\\{([^}]*)\\}`, 'g')
					),
					(m) => m[1]
				).join('\n');
				expect(restDecls, `${relPath} .${cls} does not downgrade border`).not.toContain(
					'var(--md-sys-color-outline-variant)'
				);

				const hoverDecls = Array.from(
					cleanStyle.matchAll(
						new RegExp(
							`(?:^|[}\\n,])\\s*\\.${escapeRe(cls)}:hover(?::not\\([^)]*\\))?\\s*(?:,[^{]*)?\\{([^}]*)\\}`,
							'g'
						)
					),
					(m) => m[1]
				).join('\n');
				expect(hoverDecls, `${relPath} .${cls}:hover does not downgrade border`).not.toMatch(
					/border(?:-color)?\s*:[^;]*var\(--md-sys-color-outline(?:-variant)?\)/
				);
			}
		}
	});

	it('meets WCAG 2.1 AA for all semantic status colors on canvas, elevated, and container-tint surfaces', () => {
		for (const mode of MODES) {
			const surface = parseOklch(resolveVar('--md-sys-color-surface', tokens, mode));
			const container = parseOklch(resolveVar('--md-sys-color-surface-container', tokens, mode));

			for (const status of SEMANTIC_STATUSES) {
				const fg = parseOklch(resolveVar(`--md-sys-color-${status}`, tokens, mode));
				const tint = parseOklch(resolveVar(`--md-sys-color-${status}-container`, tokens, mode));

				expect(contrastRatio(fg, surface), `${mode} ${status} on surface`).toBeGreaterThanOrEqual(
					4.5
				);
				expect(
					contrastRatio(fg, container),
					`${mode} ${status} on surface-container`
				).toBeGreaterThanOrEqual(4.5);
				expect(
					contrastRatio(fg, tint),
					`${mode} ${status} on ${status}-container`
				).toBeGreaterThanOrEqual(4.5);
			}
		}
	});

	it('separates semantic hues by >= 45deg, balances their perceptual lightness, and stays inside sRGB gamut', () => {
		for (const mode of MODES) {
			const resolved = SEMANTIC_STATUSES.map((status) => ({
				status,
				color: parseOklch(resolveVar(`--md-sys-color-${status}`, tokens, mode))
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

describe('design token hygiene', () => {
	it('has no unreferenced :root custom properties and no undefined var() references', () => {
		const files = collectSourceFiles(SRC_DIR);
		const referenced = new Set<string>();
		const localDefined = new Set<string>();

		for (const file of files) {
			const content = readFileSync(file, 'utf-8');
			for (const match of content.matchAll(/var\(\s*(--[\w-]+)/g)) {
				referenced.add(match[1]);
			}
			for (const match of content.matchAll(/getPropertyValue\(\s*['"](--[\w-]+)['"]\s*\)/g)) {
				referenced.add(match[1]);
			}
			if (!file.endsWith('tokens.css')) {
				for (const match of content.matchAll(/(?:style:|^\s*)(--[\w-]+)\s*[:=]/gm)) {
					localDefined.add(match[1]);
				}
			}
		}

		const unused = [...tokens.keys()].filter((name) => !referenced.has(name));
		const undefinedRefs = [...referenced].filter(
			(name) => !tokens.has(name) && !localDefined.has(name)
		);

		expect(unused, 'unreferenced :root tokens in tokens.css').toEqual([]);
		expect(undefinedRefs, 'undefined CSS custom property references').toEqual([]);
	});

	it('keeps non-token stylesheets in src/lib/styles/ free of hardcoded colors and referencing only valid tokens', () => {
		const styleFiles = readdirSync(STYLES_DIR).filter(
			(name) => name.endsWith('.css') && name !== 'tokens.css'
		);

		expect(styleFiles).toContain('index.css');
		expect(styleFiles).toContain('primitives.css');

		for (const name of styleFiles) {
			const clean = readFileSync(resolve(STYLES_DIR, name), 'utf-8').replace(
				/\/\*[\s\S]*?\*\//g,
				''
			);
			const rawColors = clean.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/g) ?? [];
			const refs = [...clean.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
			const missing = refs.filter((ref) => !tokens.has(ref));

			expect(rawColors, `hardcoded color literals in ${name}`).toEqual([]);
			expect(missing, `undefined tokens in ${name}`).toEqual([]);
		}
	});

	it('disallows raw numeric z-index literals in Svelte component styles', () => {
		const svelteFiles = collectSourceFiles(SRC_DIR).filter((file) => file.endsWith('.svelte'));
		const violations: string[] = [];

		for (const file of svelteFiles) {
			const content = readFileSync(file, 'utf-8');
			for (const styleMatch of content.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
				const clean = styleMatch[1].replace(/\/\*[\s\S]*?\*\//g, '');
				for (const decl of clean.matchAll(/z-index\s*:\s*([^;}\n]+)/g)) {
					const value = decl[1].trim();
					if (!/^(?:auto|var\(--z-[\w-]+\))$/.test(value)) {
						violations.push(`${file.slice(SRC_DIR.length + 1)}: z-index: ${value}`);
					}
				}
			}
		}

		expect(violations, 'raw z-index declarations in .svelte <style> blocks').toEqual([]);
	});

	it('disallows raw hex/rgb/hsl/oklch color literals in Svelte component styles', () => {
		const svelteFiles = collectSourceFiles(SRC_DIR).filter((file) => file.endsWith('.svelte'));
		const violations: string[] = [];

		for (const file of svelteFiles) {
			const content = readFileSync(file, 'utf-8');
			for (const styleMatch of content.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
				const clean = styleMatch[1].replace(/\/\*[\s\S]*?\*\//g, '');
				const rawColors = clean.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/g);
				if (rawColors) {
					violations.push(`${file.slice(SRC_DIR.length + 1)}: ${rawColors.join(', ')}`);
				}
			}
		}

		expect(violations, 'raw hex/rgb/hsl/oklch colors in .svelte <style> blocks').toEqual([]);
	});
});
