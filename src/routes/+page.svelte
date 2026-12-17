<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import CanvasDemo from '#lib/components/landing/CanvasDemo.svelte';
	import ChainPreview from '#lib/components/landing/ChainPreview.svelte';
	import LandingSidebar from '#lib/components/landing/LandingSidebar.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import {
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';

	const SIDEBAR_STORAGE_KEY = 'deriv:sidebar-thin:v1';

	const OUTLINE_ITEMS = [
		{ id: 'overview', label: 'Overview', icon: 'crosshair' },
		{ id: 'workflow', label: 'How it works', icon: 'capture' },
		{ id: 'engines', label: 'OCR engines', icon: 'sigma' },
		{ id: 'chains', label: 'Chains & export', icon: 'link-2' },
		{ id: 'privacy', label: 'Privacy', icon: 'sliders' }
	] as const;

	const WORKFLOW_STEPS = [
		{
			num: '01',
			title: 'Write, paste, or snap',
			body: 'Sketch with mouse, touch, or pressure-sensitive stylus on an infinite canvas, paste screenshots, or snap a photo with your camera.'
		},
		{
			num: '02',
			title: 'Capture any region',
			body: 'Draw a selection box around an expression. Deriv snaps tightly around your strokes and keeps every capture editable in place.'
		},
		{
			num: '03',
			title: 'Edit & copy clean LaTeX',
			body: 'Preview rendered KaTeX immediately, adjust the LaTeX inline, attach step comments, and copy for papers, notes, or LLMs.'
		}
	] as const;

	const ENGINES = [
		{
			tag: 'Default · Offline',
			title: 'In-browser ONNX',
			body: 'Runs inside a dedicated Web Worker so the canvas stays responsive. Model weights cache locally after the first run.'
		},
		{
			tag: 'Local server',
			title: 'Ollama',
			body: 'Connect to a vision model running on your own machine for fast private recognition with zero external API calls.'
		},
		{
			tag: 'Optional · Your key',
			title: 'BYOK (Gemini / OpenAI)',
			body: 'Plug in your own API key when you want cloud accuracy on dense multi-line pages. Keys stay strictly in localStorage.'
		}
	] as const;

	const PRIVACY_POINTS = [
		{
			title: 'Zero accounts',
			body: 'Open /app and start writing immediately—no signup, waitlist, or cloud lock-in.'
		},
		{
			title: 'Local IndexedDB',
			body: 'Strokes, pasted images, captures, and linked chains save automatically in your browser.'
		},
		{
			title: 'Zero telemetry',
			body: 'Your equations never hit a Deriv backend. This app compiles as a static client-side SPA.'
		},
		{
			title: 'One-click wipe',
			body: 'Clear all saved boards, model caches, keys, and UI preferences from settings anytime.'
		}
	] as const;

	let themePreference = $state<ThemePreference>('system');
	let systemPrefersDark = $state(false);
	let sidebarCollapsed = $state(false);
	let activeSectionId = $state('overview');

	const resolvedTheme = $derived(resolveTheme(themePreference, systemPrefersDark));

	$effect(() => {
		if (typeof document !== 'undefined') {
			document.documentElement.dataset.theme = resolvedTheme;
		}
	});

	function handleToggleCollapse(): void {
		sidebarCollapsed = !sidebarCollapsed;
		try {
			localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarCollapsed ? '1' : '0');
		} catch {
			// ignore storage failures
		}
	}

	function handleCycleTheme(): void {
		themePreference = nextThemePreference(themePreference);
		saveThemePreference(themePreference);
	}

	onMount(() => {
		themePreference = loadThemePreference();
		try {
			sidebarCollapsed = localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
		} catch {
			// ignore storage failures
		}

		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		systemPrefersDark = mediaQuery.matches;
		const onMediaChange = (e: MediaQueryListEvent) => {
			systemPrefersDark = e.matches;
		};
		mediaQuery.addEventListener('change', onMediaChange);

		let observer: IntersectionObserver | undefined;
		if (typeof IntersectionObserver !== 'undefined') {
			observer = new IntersectionObserver(
				(entries) => {
					const visible = entries
						.filter((entry) => entry.isIntersecting)
						.sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
					if (visible?.target.id) {
						activeSectionId = visible.target.id;
					}
				},
				{ rootMargin: '-18% 0px -60% 0px', threshold: [0.1, 0.35, 0.6] }
			);
			for (const item of OUTLINE_ITEMS) {
				const el = document.getElementById(item.id);
				if (el) observer.observe(el);
			}
		}

		return () => {
			mediaQuery.removeEventListener('change', onMediaChange);
			observer?.disconnect();
		};
	});
</script>

<svelte:head>
	<title>Deriv — Infinite Math Scratchpad</title>
	<meta
		name="description"
		content="Client-side infinite math canvas with handwritten derivation capture, multi-provider math OCR, and KaTeX rendering."
	/>
</svelte:head>

<div class="site-shell" data-theme={resolvedTheme}>
	<a class="skip-link" href="#main-content">Skip to content</a>

	<LandingSidebar
		items={OUTLINE_ITEMS}
		activeId={activeSectionId}
		collapsed={sidebarCollapsed}
		{themePreference}
		onToggleCollapse={handleToggleCollapse}
		onCycleTheme={handleCycleTheme}
	/>

	<main id="main-content" class="canvas-surface">
		<div class="content-flow">
			<section id="overview" class="hero-section" aria-labelledby="landing-title">
				<div class="hero-copy">
					<h1 id="landing-title">Write math freely. Turn ink into LaTeX locally.</h1>
					<p class="lead">
						An infinite math scratchpad built for your browser. Sketch derivations or paste
						screenshots, capture regions, and get editable KaTeX with zero accounts.
					</p>
					<div class="hero-actions">
						<a class="cta-primary" href={resolve('/app')}>
							<Icon name="write" size={16} />
							<span>Open canvas</span>
						</a>
						<a class="cta-secondary" href="#workflow">See how it works</a>
					</div>
				</div>

				<CanvasDemo />
			</section>

			<section id="workflow" class="editorial-section" aria-labelledby="workflow-title">
				<div class="section-head">
					<h2 id="workflow-title">From scratchpad to LaTeX in three steps</h2>
					<p class="section-lead">
						Everything stays spatially organized on one canvas, so your handwritten work and final
						equations stay side by side.
					</p>
				</div>

				<ol class="steps-grid">
					{#each WORKFLOW_STEPS as step (step.num)}
						<li class="info-card">
							<span class="step-num" aria-hidden="true">{step.num}</span>
							<h3>{step.title}</h3>
							<p>{step.body}</p>
						</li>
					{/each}
				</ol>
			</section>

			<section id="engines" class="editorial-section" aria-labelledby="engines-title">
				<div class="section-head">
					<h2 id="engines-title">Pick the OCR engine you trust</h2>
					<p class="section-lead">
						Switch engines globally or override per capture—everything from offline Web Worker
						inference to your own API key.
					</p>
				</div>

				<div class="cards-grid">
					{#each ENGINES as engine (engine.title)}
						<article class="info-card">
							<span class="card-tag">{engine.tag}</span>
							<h3>{engine.title}</h3>
							<p>{engine.body}</p>
						</article>
					{/each}
				</div>
			</section>

			<section id="chains" class="editorial-section" aria-labelledby="chains-title">
				<div class="section-head">
					<h2 id="chains-title">Link steps into clean derivation chains</h2>
					<p class="section-lead">
						Connect captures with arrows, annotate transitions, and export the whole derivation in a
						single copy.
					</p>
				</div>

				<ChainPreview />
			</section>

			<section id="privacy" class="editorial-section" aria-labelledby="privacy-title">
				<div class="section-head">
					<h2 id="privacy-title">Local-first by default</h2>
					<p class="section-lead">
						Deriv runs as a static client-side app with no backend database, no tracking scripts,
						and no subscription wall.
					</p>
				</div>

				<div class="privacy-grid">
					{#each PRIVACY_POINTS as point (point.title)}
						<div class="privacy-item">
							<h3>{point.title}</h3>
							<p>{point.body}</p>
						</div>
					{/each}
				</div>

				<div class="closing-cta">
					<div class="closing-copy">
						<h3>Ready to derive?</h3>
						<p>Open the infinite canvas and start writing in seconds.</p>
					</div>
					<a class="cta-primary" href={resolve('/app')}>
						<Icon name="write" size={16} />
						<span>Open canvas</span>
					</a>
				</div>
			</section>
		</div>
	</main>
</div>

<style>
	:global(html) {
		scroll-behavior: smooth;
	}

	@media (prefers-reduced-motion: reduce) {
		:global(html) {
			scroll-behavior: auto;
		}
	}

	.site-shell {
		min-block-size: 100dvh;
		display: flex;
		flex-direction: column;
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

	.canvas-surface {
		box-sizing: border-box;
		flex: 1 1 auto;
		min-inline-size: 0;
		margin: 0 var(--space-2) var(--space-2);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sheet-sm);
		box-shadow: var(--shadow-sheet);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1.5rem 1.5rem;
		padding-inline: clamp(var(--space-4), 4vw, calc(var(--space-4) * 3));
		padding-block: clamp(calc(var(--space-4) * 1.5), 4vw, calc(var(--space-4) * 3));
	}

	.content-flow {
		min-inline-size: 0;
		inline-size: min(100%, 62rem);
		margin-inline: auto;
		display: grid;
		gap: clamp(calc(var(--space-4) * 3), 6vw, calc(var(--space-4) * 4.5));
		padding-block-end: calc(var(--space-4) * 2);
	}

	.hero-section {
		min-inline-size: 0;
		display: grid;
		gap: calc(var(--space-4) * 1.75);
		scroll-margin-block-start: calc(var(--space-4) * 2);
	}

	.hero-copy {
		display: grid;
		gap: var(--space-3-5);
		max-inline-size: 46rem;
	}

	h1 {
		margin: 0;
		font-size: clamp(2rem, 1.35rem + 2.6vw, 3.25rem);
		font-weight: 650;
		line-height: 1.1;
		letter-spacing: -0.025em;
		color: var(--color-fg);
		text-wrap: balance;
	}

	.lead {
		margin: 0;
		max-inline-size: 58ch;
		font-size: clamp(var(--text-base), 0.9rem + 0.3vw, 1.1rem);
		line-height: 1.55;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		padding-block-start: var(--space-1);
	}

	.cta-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-block-size: 2.75rem;
		padding-inline: calc(var(--space-4) * 1.25);
		padding-block: var(--space-2-5);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-md);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-base);
		font-weight: 500;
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
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		padding-block: var(--space-2-5);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-base);
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition: background-color var(--motion) ease;
	}

	.cta-secondary:hover {
		background: var(--color-bg-muted);
	}

	.editorial-section {
		min-inline-size: 0;
		display: grid;
		gap: calc(var(--space-4) * 1.25);
		scroll-margin-block-start: calc(var(--space-4) * 2);
	}

	.section-head {
		display: grid;
		gap: var(--space-1-5);
		max-inline-size: 44rem;
	}

	h2 {
		margin: 0;
		font-size: clamp(1.35rem, 1.1rem + 1vw, 1.85rem);
		font-weight: 600;
		line-height: var(--leading-tight);
		letter-spacing: -0.02em;
		color: var(--color-fg);
		text-wrap: balance;
	}

	.section-lead {
		margin: 0;
		font-size: var(--text-base);
		line-height: 1.5;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.steps-grid,
	.cards-grid {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15.5rem), 1fr));
		gap: var(--space-3-5);
	}

	.info-card {
		display: grid;
		align-content: start;
		gap: var(--space-2);
		padding: calc(var(--space-4) * 1.25);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sheet);
	}

	.step-num,
	.card-tag {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-fg-subtle);
	}

	h3 {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.info-card p,
	.privacy-item p,
	.closing-copy p {
		margin: 0;
		font-size: var(--text-sm);
		line-height: 1.55;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.privacy-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
		gap: var(--space-3-5);
		padding: calc(var(--space-4) * 1.25);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
	}

	.privacy-item {
		display: grid;
		align-content: start;
		gap: var(--space-1-5);
	}

	.privacy-item h3 {
		font-size: var(--text-base);
	}

	.closing-cta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		padding: calc(var(--space-4) * 1.5);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sheet);
		box-shadow: var(--shadow-sheet);
	}

	.closing-copy {
		display: grid;
		gap: var(--space-1);
	}

	@media (min-width: 48rem) {
		.site-shell {
			flex-direction: row;
		}

		.canvas-surface {
			margin: var(--space-2) var(--space-2) var(--space-2) 0;
			border-radius: var(--radius-sheet);
		}
	}
</style>
