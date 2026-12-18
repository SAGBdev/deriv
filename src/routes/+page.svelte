<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import CanvasDemo from '#lib/components/landing/CanvasDemo.svelte';
	import ChainPreview from '#lib/components/landing/ChainPreview.svelte';
	import EnginePreview from '#lib/components/landing/EnginePreview.svelte';
	import SimplePreview from '#lib/components/landing/SimplePreview.svelte';
	import Icon, { type IconName } from '#lib/components/ui/Icon.svelte';
	import BrandMark from '#lib/components/workspace/BrandMark.svelte';
	import {
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';

	type FeatureId = 'capture' | 'chains' | 'engines' | 'simple' | 'controls';

	interface FeatureNavItem {
		id: FeatureId;
		step: string;
		icon: IconName;
		title: string;
		subtitle: string;
		hint: string;
		tone: 'info' | 'chain' | 'success' | 'accent';
	}

	const FEATURE_NAV: readonly FeatureNavItem[] = [
		{
			id: 'capture',
			step: '01',
			icon: 'capture',
			title: 'Ink & Capture',
			subtitle: 'Write or snap to KaTeX',
			hint: 'Draw a rounded capture group over handwriting, pasted screenshots, or photos for instant editable KaTeX.',
			tone: 'info'
		},
		{
			id: 'chains',
			step: '02',
			icon: 'link-2',
			title: 'Derivation chains',
			subtitle: 'Link steps & export',
			hint: 'Connect separate captures with labeled transformation steps and copy as aligned, gather, or Markdown.',
			tone: 'chain'
		},
		{
			id: 'engines',
			step: '03',
			icon: 'sigma',
			title: 'Compute engines',
			subtitle: 'ONNX, Ollama, or BYOK',
			hint: 'Small math OCR models run in a browser Web Worker by default, or point at local Ollama or your own API key.',
			tone: 'success'
		},
		{
			id: 'simple',
			step: '04',
			icon: 'message-square',
			title: 'Simplified mode',
			subtitle: 'Fast mobile snap & copy',
			hint: 'A focused phone-first flow: snap or crop a formula, inspect the KaTeX result, and copy $$…$$ in one tap.',
			tone: 'accent'
		},
		{
			id: 'controls',
			step: '05',
			icon: 'sliders',
			title: 'Canvas controls',
			subtitle: 'Shortcuts & inputs',
			hint: 'Stylus, touch, mouse, image drop, and single-key tools—auto-saved in IndexedDB with zero login.',
			tone: 'accent'
		}
	] as const;

	const INPUT_MODES = [
		{ icon: 'write' as const, label: 'Stylus · Touch · Mouse' },
		{ icon: 'image-plus' as const, label: 'Paste / Drop image' },
		{ icon: 'camera' as const, label: 'Camera snap' }
	] as const;

	const WORKSPACE_KEYS = [
		{ key: 'W', label: 'Write ink', icon: 'write' as const },
		{ key: 'C', label: 'Capture', icon: 'capture' as const },
		{ key: 'L', label: 'Link steps', icon: 'link-2' as const },
		{ key: 'S', label: 'Select', icon: 'select' as const },
		{ key: 'E', label: 'Erase ink', icon: 'erase' as const },
		{ key: 'F', label: 'Fit canvas', icon: 'crosshair' as const }
	] as const;

	let themePreference = $state<ThemePreference>('system');
	let systemPrefersDark = $state(false);
	let hoveredFeature = $state<FeatureId | null>(null);
	let pinnedFeature = $state<FeatureId | null>(null);

	const activeFeature = $derived(hoveredFeature ?? pinnedFeature);
	const activeFeatureMeta = $derived(FEATURE_NAV.find((item) => item.id === activeFeature) ?? null);

	const resolvedTheme = $derived(resolveTheme(themePreference, systemPrefersDark));
	const themeIcon = $derived(
		themePreference === 'system' ? 'sun-moon' : themePreference === 'light' ? 'sun' : 'moon'
	);
	const themeLabel = $derived(
		themePreference === 'system' ? 'System' : themePreference === 'light' ? 'Light' : 'Dark'
	);

	$effect(() => {
		if (typeof document !== 'undefined') {
			document.documentElement.dataset.theme = resolvedTheme;
		}
	});

	function handleCycleTheme(): void {
		themePreference = nextThemePreference(themePreference);
		saveThemePreference(themePreference);
	}

	function handleSelectFeature(id: FeatureId): void {
		if (pinnedFeature === id) {
			pinnedFeature = null;
			return;
		}
		pinnedFeature = id;
		const target = document.getElementById(`feature-${id}`);
		if (target) {
			const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			target.scrollIntoView({
				behavior: reducedMotion ? 'auto' : 'smooth',
				block: 'center'
			});
		}
	}

	function isHighlighted(id: FeatureId): boolean {
		return activeFeature === id;
	}

	function isDimmed(id: FeatureId): boolean {
		return activeFeature !== null && activeFeature !== id;
	}

	onMount(() => {
		void import('katex/dist/katex.min.css').catch(() => {});

		themePreference = loadThemePreference();

		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		systemPrefersDark = mediaQuery.matches;
		const onMediaChange = (e: MediaQueryListEvent) => {
			systemPrefersDark = e.matches;
		};
		mediaQuery.addEventListener('change', onMediaChange);

		return () => {
			mediaQuery.removeEventListener('change', onMediaChange);
		};
	});
</script>

<svelte:head>
	<title>Deriv — Infinite Math Scratchpad</title>
	<meta
		name="description"
		content="Fast, lean infinite math canvas in your browser with in-browser ONNX, Ollama, and BYOK math OCR, KaTeX rendering, and linked derivation chains."
	/>
</svelte:head>

<div class="site-shell" data-theme={themePreference === 'system' ? undefined : resolvedTheme}>
	<a class="skip-link" href="#main-content">Skip to content</a>

	<aside class="landing-rail" aria-label="Workspace overview">
		<div class="rail-mobile-brand">
			<a class="brand-link" href={resolve('/')} aria-label="Deriv home">
				<BrandMark />
			</a>
		</div>

		<div class="rail-explore">
			<span class="rail-section-label">Walkthrough</span>
			<nav class="rail-nav" aria-label="Feature spotlight">
				{#each FEATURE_NAV as item (item.id)}
					{@const isActive = activeFeature === item.id}
					{@const isPinned = pinnedFeature === item.id}
					<button
						type="button"
						class={['rail-item', `tone-${item.tone}`, { active: isActive, pinned: isPinned }]}
						aria-pressed={isPinned}
						onmouseenter={() => (hoveredFeature = item.id)}
						onmouseleave={() => {
							if (hoveredFeature === item.id) hoveredFeature = null;
						}}
						onfocus={() => (hoveredFeature = item.id)}
						onblur={() => {
							if (hoveredFeature === item.id) hoveredFeature = null;
						}}
						onclick={() => handleSelectFeature(item.id)}
					>
						<span class="rail-item-icon" aria-hidden="true">
							<Icon name={item.icon} size={16} />
						</span>
						<span class="rail-item-copy">
							<span class="rail-item-title">{item.title}</span>
							<span class="rail-item-sub">{item.subtitle}</span>
						</span>
						<span class="rail-step-num" aria-hidden="true">{item.step}</span>
					</button>
				{/each}
			</nav>

			<div class="rail-divider" aria-hidden="true"></div>

			<div class="rail-context-note" aria-live="polite">
				{#if activeFeatureMeta}
					<p class="context-copy">
						<strong>{activeFeatureMeta.title}:</strong>
						{activeFeatureMeta.hint}
					</p>
				{:else}
					<p class="context-copy">
						Hover or click a step to spotlight it on the canvas. <strong>Zero login</strong>—open
						and start writing.
					</p>
				{/if}
			</div>
		</div>

		<div class="rail-footer">
			<button
				type="button"
				class="theme-btn"
				onclick={handleCycleTheme}
				aria-label={`${themeLabel} Theme — click to switch`}
				title={`Theme: ${themeLabel}`}
			>
				<span class="theme-btn-main">
					<Icon name={themeIcon} size={15} />
					<span class="theme-label">{themeLabel}</span>
				</span>
				<span class="theme-hint">Theme</span>
			</button>

			<div class="rail-desktop-brand">
				<a class="brand-link" href={resolve('/')} aria-label="Deriv home">
					<BrandMark />
				</a>
				<span class="static-tag">Static SPA</span>
			</div>
		</div>
	</aside>

	<main id="main-content" class="canvas-sheet">
		<div class="sheet-inner">
			<header class="hero-stage" aria-labelledby="landing-title">
				<div class="hero-eyebrow">
					<span class="status-dot" aria-hidden="true"></span>
					<span>In-browser math OCR · Zero accounts or backend</span>
				</div>

				<h1 id="landing-title">Write math freely. Instant LaTeX in place.</h1>

				<p class="lead">
					A lean infinite math scratchpad running small, purpose-built OCR models close to you—live
					KaTeX rendering and linked derivation chains with zero round-trips.
				</p>

				<div class="hero-cta-row">
					<a class="cta-primary" href={resolve('/app')}>
						<Icon name="write" size={16} />
						<span>Open scratchpad</span>
					</a>
					<a class="cta-secondary" href={resolve('/simple')}>
						<Icon name="message-square" size={16} />
						<span>Simplified mode</span>
					</a>
				</div>
			</header>

			<section class="bento-grid" aria-label="Deriv features">
				<div
					id="feature-capture"
					class={[
						'tile-slot',
						'demo-slot',
						'tone-info',
						{ highlighted: isHighlighted('capture'), dimmed: isDimmed('capture') }
					]}
				>
					<CanvasDemo />
				</div>

				<div
					id="feature-chains"
					class={[
						'tile-slot',
						'chain-slot',
						'tone-chain',
						{ highlighted: isHighlighted('chains'), dimmed: isDimmed('chains') }
					]}
				>
					<ChainPreview />
				</div>

				<div
					id="feature-engines"
					class={[
						'tile-slot',
						'engine-slot',
						'tone-success',
						{ highlighted: isHighlighted('engines'), dimmed: isDimmed('engines') }
					]}
				>
					<EnginePreview />
				</div>

				<div
					id="feature-simple"
					class={[
						'tile-slot',
						'simple-slot',
						'tone-accent',
						{ highlighted: isHighlighted('simple'), dimmed: isDimmed('simple') }
					]}
				>
					<SimplePreview />
				</div>

				<section
					id="feature-controls"
					class={[
						'tile',
						'controls-tile',
						'tone-accent',
						{ highlighted: isHighlighted('controls'), dimmed: isDimmed('controls') }
					]}
					aria-labelledby="shortcuts-heading"
				>
					<div class="controls-head">
						<div class="controls-title-group">
							<span class="step-index">05</span>
							<h2 id="shortcuts-heading" class="tile-heading">Canvas controls &amp; inputs</h2>
						</div>
						<span class="persist-note">Auto-saved in IndexedDB</span>
					</div>

					<ul class="input-strip" aria-label="Supported input methods">
						{#each INPUT_MODES as mode (mode.label)}
							<li class="input-chip">
								<Icon name={mode.icon} size={13} />
								<span>{mode.label}</span>
							</li>
						{/each}
					</ul>

					<ul class="shortcut-list">
						{#each WORKSPACE_KEYS as item (item.key)}
							<li class="shortcut-row">
								<span class="shortcut-label">
									<Icon name={item.icon} size={13} />
									<span>{item.label}</span>
								</span>
								<kbd>{item.key}</kbd>
							</li>
						{/each}
					</ul>

					<div class="shortcuts-foot">
						<span><kbd>Space</kbd> + drag to pan</span>
						<span><kbd>0</kbd> reset zoom</span>
					</div>
				</section>
			</section>
		</div>
	</main>
</div>

<style>
	.site-shell {
		box-sizing: border-box;
		min-block-size: 100dvh;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-2);
		background: var(--color-shell);
		color: var(--color-fg);
	}

	.skip-link {
		position: fixed;
		inset-block-start: var(--space-3);
		inset-inline-start: var(--space-3);
		z-index: 100;
		padding-inline: var(--space-3);
		padding-block: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		text-decoration: none;
		transform: translateY(-200%);
	}

	.skip-link:focus-visible {
		transform: translateY(0);
	}

	/* Left rail — collapses to a slim top bar on mobile (< 48rem), mirrors WorkspaceShell */
	.landing-rail {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding-inline: var(--space-2);
		min-block-size: 2.5rem;
		flex-shrink: 0;
	}

	.rail-mobile-brand {
		display: flex;
		align-items: center;
	}

	.rail-explore,
	.rail-desktop-brand,
	.theme-hint {
		display: none;
	}

	.brand-link {
		display: inline-flex;
		align-items: center;
		text-decoration: none;
		border-radius: var(--radius-sm);
	}

	.brand-link :global(.brand-mark) {
		padding-inline-start: 0;
		inline-size: auto;
	}

	.rail-footer {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.theme-btn {
		display: inline-flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-block-size: 2rem;
		padding-inline: var(--space-2-5);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		background: color-mix(in oklab, var(--color-bg-subtle) 75%, transparent);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.theme-btn:hover {
		background: var(--color-bg-subtle);
		border-color: var(--color-border);
		color: var(--color-fg);
	}

	.theme-btn-main {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
	}

	.theme-hint {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--color-fg-subtle);
	}

	/* Main elevated dot-grid canvas sheet */
	.canvas-sheet {
		box-sizing: border-box;
		flex: 1 1 auto;
		min-inline-size: 0;
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1.5rem 1.5rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sheet-sm);
		box-shadow: var(--shadow-sheet);
	}

	.sheet-inner {
		box-sizing: border-box;
		inline-size: 100%;
		padding-inline: var(--space-3-5);
		padding-block-end: calc(var(--space-4) * 2.5);
		display: flex;
		flex-direction: column;
	}

	/* Breathing centered Hero directly on paper */
	.hero-stage {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: var(--space-3-5);
		max-inline-size: 46rem;
		margin-inline: auto;
		padding-block: clamp(3rem, 9dvh, 6.5rem) clamp(2.5rem, 7dvh, 4.75rem);
		padding-inline: var(--space-2);
	}

	.hero-eyebrow {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		padding-inline: var(--space-3);
		padding-block: var(--space-1);
		border-radius: var(--radius-pill);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-fg-muted);
	}

	.status-dot {
		inline-size: 0.4375rem;
		block-size: 0.4375rem;
		border-radius: var(--radius-pill);
		background: var(--color-success);
		flex-shrink: 0;
	}

	h1 {
		margin: 0;
		font-size: clamp(2rem, 1.5rem + 2vw, 3.125rem);
		font-weight: 680;
		line-height: 1.08;
		letter-spacing: -0.03em;
		color: var(--color-fg);
		text-wrap: balance;
	}

	.lead {
		margin: 0;
		max-inline-size: 50ch;
		font-size: clamp(0.9375rem, 0.9rem + 0.2vw, 1.0625rem);
		line-height: 1.55;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.hero-cta-row {
		margin-block-start: var(--space-2);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-3);
	}

	.cta-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-block-size: 2.75rem;
		padding-inline: calc(var(--space-4) * 1.25);
		padding-block: var(--space-2);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-md);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-base);
		font-weight: 560;
		text-decoration: none;
		white-space: nowrap;
		transition:
			opacity var(--motion) ease,
			transform var(--motion) ease;
	}

	.cta-primary:hover {
		opacity: 0.9;
	}

	.cta-primary:active {
		transform: translateY(1px);
	}

	.cta-secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		padding-block: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-base);
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			transform var(--motion) ease;
	}

	.cta-secondary:hover {
		background: var(--color-bg-muted);
		border-color: var(--color-border-strong);
	}

	.cta-secondary:active {
		transform: translateY(1px);
	}

	/* Full-width Bento Grid */
	.bento-grid {
		inline-size: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
	}

	.tile-slot {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-lg);
		transition:
			opacity var(--motion) ease,
			transform var(--motion) ease,
			box-shadow var(--motion) ease;
	}

	.tile-slot > :global(*) {
		flex: 1 1 auto;
		box-shadow: 0 1px 2px light-dark(oklch(0.2 0.005 var(--neutral-hue) / 0.04), rgb(0 0 0 / 0.2));
	}

	.tile {
		box-sizing: border-box;
		min-inline-size: 0;
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-lg);
		padding: calc(var(--space-4) * 1.1);
		box-shadow: 0 1px 2px light-dark(oklch(0.2 0.005 var(--neutral-hue) / 0.04), rgb(0 0 0 / 0.2));
		transition:
			opacity var(--motion) ease,
			transform var(--motion) ease,
			border-color var(--motion) ease,
			box-shadow var(--motion) ease;
	}

	/* Spotlight emphasis & dimming */
	.tile-slot.dimmed,
	.tile.dimmed {
		opacity: 0.44;
	}

	.tile-slot.highlighted,
	.tile.highlighted {
		transform: translateY(-2px);
	}

	.tile-slot.highlighted.tone-info > :global(*) {
		border-color: var(--color-info);
		box-shadow:
			0 0 0 2px color-mix(in oklab, var(--color-info) 22%, transparent),
			var(--shadow-popover);
	}

	.tile-slot.highlighted.tone-chain > :global(*) {
		border-color: var(--color-chain);
		box-shadow:
			0 0 0 2px color-mix(in oklab, var(--color-chain) 22%, transparent),
			var(--shadow-popover);
	}

	.tile-slot.highlighted.tone-success > :global(*) {
		border-color: var(--color-success);
		box-shadow:
			0 0 0 2px color-mix(in oklab, var(--color-success) 22%, transparent),
			var(--shadow-popover);
	}

	.tile-slot.highlighted.tone-accent > :global(*),
	.tile.highlighted.tone-accent {
		border-color: var(--color-accent);
		box-shadow:
			0 0 0 2px color-mix(in oklab, var(--color-accent) 18%, transparent),
			var(--shadow-popover);
	}

	/* Controls & inputs card */
	.controls-tile {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.controls-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.controls-title-group {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.step-index {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-fg-subtle);
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.persist-note {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.input-strip {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1-5);
	}

	.input-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.shortcut-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}

	.shortcut-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.shortcut-label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		min-inline-size: 0;
	}

	.shortcuts-foot {
		margin-block-start: auto;
		padding-block-start: var(--space-2-5);
		border-block-start: 1px solid var(--color-border-subtle);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	/* Desktop shell: pinned left rail matching /app + full-width scrollable canvas sheet */
	@media (min-width: 48rem) {
		.site-shell {
			flex-direction: row;
			block-size: 100dvh;
			overflow: hidden;
		}

		.landing-rail {
			inline-size: var(--sidebar-width-wide);
			flex-direction: column;
			align-items: stretch;
			justify-content: flex-start;
			padding-inline: var(--space-1-5);
			padding-block: var(--space-3) var(--space-2);
			gap: var(--space-3);
			overflow-y: auto;
		}

		.rail-mobile-brand {
			display: none;
		}

		.rail-explore {
			display: flex;
			flex-direction: column;
			gap: var(--space-2-5);
		}

		.rail-section-label {
			padding-inline: var(--space-2-5);
			font-size: 0.6875rem;
			font-weight: 600;
			text-transform: uppercase;
			letter-spacing: 0.07em;
			color: var(--color-fg-subtle);
		}

		.rail-nav {
			display: flex;
			flex-direction: column;
			gap: var(--space-1);
		}

		.rail-item {
			box-sizing: border-box;
			inline-size: 100%;
			display: flex;
			align-items: flex-start;
			gap: var(--space-2-5);
			padding-inline: var(--space-2-5);
			padding-block: var(--space-2);
			border: 1px solid transparent;
			border-radius: var(--radius-md);
			background: transparent;
			color: var(--color-fg-muted);
			text-align: start;
			cursor: pointer;
			transition:
				background-color var(--motion) ease,
				border-color var(--motion) ease,
				color var(--motion) ease;
		}

		.rail-item:hover,
		.rail-item.active {
			background: var(--color-bg-subtle);
			border-color: var(--color-border-subtle);
			color: var(--color-fg);
		}

		.rail-item.pinned {
			border-color: var(--color-border);
		}

		.rail-item-icon {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			margin-block-start: 0.125rem;
			flex-shrink: 0;
			color: var(--color-fg-subtle);
			transition: color var(--motion) ease;
		}

		.rail-item.active.tone-info .rail-item-icon {
			color: var(--color-info);
		}

		.rail-item.active.tone-chain .rail-item-icon {
			color: var(--color-chain);
		}

		.rail-item.active.tone-success .rail-item-icon {
			color: var(--color-success);
		}

		.rail-item.active.tone-accent .rail-item-icon {
			color: var(--color-fg);
		}

		.rail-item-copy {
			flex: 1 1 auto;
			display: flex;
			flex-direction: column;
			gap: var(--space-0-5);
			min-inline-size: 0;
		}

		.rail-item-title {
			font-size: var(--text-sm);
			font-weight: 560;
			line-height: var(--leading-tight);
			color: inherit;
		}

		.rail-item-sub {
			font-size: var(--text-xs);
			line-height: 1.3;
			color: var(--color-fg-subtle);
		}

		.rail-step-num {
			font-family: var(--font-mono);
			font-size: 0.6875rem;
			color: var(--color-fg-subtle);
			margin-block-start: 0.125rem;
		}

		.rail-divider {
			block-size: 1px;
			margin-inline: var(--space-2-5);
			background: var(--color-border-subtle);
		}

		.rail-context-note {
			margin-inline: var(--space-1);
			padding: var(--space-2-5);
			border-radius: var(--radius-md);
			background: color-mix(in oklab, var(--color-bg-subtle) 55%, transparent);
			border: 1px dashed var(--color-border-subtle);
		}

		.context-copy {
			margin: 0;
			font-size: var(--text-xs);
			line-height: 1.5;
			color: var(--color-fg-subtle);
		}

		.context-copy strong {
			color: var(--color-fg-muted);
			font-weight: 560;
		}

		.rail-footer {
			margin-block-start: auto;
			flex-direction: column;
			align-items: stretch;
			gap: var(--space-2-5);
		}

		.theme-btn {
			inline-size: 100%;
			min-block-size: 2.25rem;
		}

		.theme-hint {
			display: inline;
		}

		.rail-desktop-brand {
			display: flex;
			align-items: center;
			justify-content: space-between;
			padding-inline: var(--space-2);
			padding-block-start: var(--space-1);
		}

		.static-tag {
			font-family: var(--font-mono);
			font-size: 0.6875rem;
			color: var(--color-fg-subtle);
		}

		.canvas-sheet {
			border-radius: var(--radius-sheet);
			overflow-y: auto;
			scroll-behavior: smooth;
		}

		.sheet-inner {
			padding-inline: clamp(1.25rem, 2.2vw, 2rem);
		}

		.hero-stage {
			padding-block: clamp(5rem, 13dvh, 8.25rem) clamp(3.75rem, 9dvh, 6rem);
		}
	}

	@media (min-width: 68rem) {
		.bento-grid {
			grid-template-columns: repeat(12, minmax(0, 1fr));
			gap: var(--space-4);
		}

		.demo-slot {
			grid-column: span 12;
		}

		.chain-slot {
			grid-column: span 6;
		}

		.engine-slot {
			grid-column: span 6;
		}

		.simple-slot {
			grid-column: span 7;
		}

		.controls-tile {
			grid-column: span 5;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.canvas-sheet {
			scroll-behavior: auto;
		}

		.tile-slot,
		.tile,
		.rail-item,
		.theme-btn,
		.cta-primary,
		.cta-secondary {
			transition: none;
		}

		.tile-slot.highlighted,
		.tile.highlighted {
			transform: none;
		}
	}
</style>
