<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import CanvasDemo from '#lib/components/landing/CanvasDemo.svelte';
	import ChainPreview from '#lib/components/landing/ChainPreview.svelte';
	import EnginePreview from '#lib/components/landing/EnginePreview.svelte';
	import SimplePreview from '#lib/components/landing/SimplePreview.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import BrandMark from '#lib/components/workspace/BrandMark.svelte';
	import {
		loadThemePreference,
		nextThemePreference,
		resolveTheme,
		saveThemePreference,
		type ThemePreference
	} from '#lib/theme.ts';

	const INPUT_MODES = [
		{ icon: 'write', label: 'Stylus · Touch · Mouse' },
		{ icon: 'image-plus', label: 'Paste / Drop image' },
		{ icon: 'camera', label: 'Camera snap' }
	] as const;

	const WORKSPACE_KEYS = [
		{ key: 'W', label: 'Write strokes', icon: 'write' },
		{ key: 'C', label: 'Capture region', icon: 'capture' },
		{ key: 'L', label: 'Link steps', icon: 'link-2' },
		{ key: 'S', label: 'Select & move', icon: 'select' },
		{ key: 'E', label: 'Erase ink', icon: 'erase' },
		{ key: 'F', label: 'Fit canvas', icon: 'crosshair' }
	] as const;

	let themePreference = $state<ThemePreference>('system');
	let systemPrefersDark = $state(false);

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

	onMount(() => {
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

<div class="site-shell" data-theme={resolvedTheme}>
	<a class="skip-link" href="#main-content">Skip to content</a>

	<header class="top-bar">
		<div class="brand-group">
			<a class="brand-link" href={resolve('/')} aria-label="Deriv home">
				<BrandMark />
			</a>
			<span class="brand-divider" aria-hidden="true"></span>
			<span class="brand-caption">Infinite math scratchpad</span>
		</div>

		<div class="top-actions">
			<span class="status-pill">Static SPA · No login</span>
			<button
				type="button"
				class="theme-btn"
				onclick={handleCycleTheme}
				aria-label={`Theme: ${themeLabel}. Click to switch theme.`}
				title={`Theme: ${themeLabel}`}
			>
				<Icon name={themeIcon} size={15} />
				<span class="theme-label">{themeLabel}</span>
			</button>
		</div>
	</header>

	<main id="main-content" class="canvas-sheet">
		<div class="bento-grid">
			<section class="tile hero-tile" aria-labelledby="landing-title">
				<div class="hero-copy">
					<h1 id="landing-title">Write math freely. Instant LaTeX in place.</h1>
					<p class="lead">
						A lean infinite canvas running small, purpose-built OCR models close to you—immediate
						KaTeX feedback with zero accounts or backend round-trips.
					</p>
				</div>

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

				<ul class="input-strip" aria-label="Supported input methods">
					{#each INPUT_MODES as mode (mode.label)}
						<li class="input-chip">
							<Icon name={mode.icon} size={13} />
							<span>{mode.label}</span>
						</li>
					{/each}
				</ul>
			</section>

			<div class="tile-slot demo-slot">
				<CanvasDemo />
			</div>

			<div class="tile-slot chain-slot">
				<ChainPreview />
			</div>

			<div class="tile-slot simple-slot">
				<SimplePreview />
			</div>

			<div class="tile-slot engine-slot">
				<EnginePreview />
			</div>

			<section class="tile shortcuts-tile" aria-labelledby="shortcuts-heading">
				<div class="shortcuts-head">
					<h2 id="shortcuts-heading" class="tile-heading">Canvas controls</h2>
					<span class="shortcuts-sub">Quick start</span>
				</div>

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
					<span class="persist-note">Auto-saved in IndexedDB</span>
				</div>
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

	.top-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding-inline: var(--space-2);
		min-block-size: 2.5rem;
		flex-shrink: 0;
	}

	.brand-group {
		display: flex;
		align-items: center;
		gap: var(--space-2-5);
		min-inline-size: 0;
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

	.brand-divider {
		display: none;
		inline-size: 1px;
		block-size: 1rem;
		background: var(--color-border);
	}

	.brand-caption {
		display: none;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		white-space: nowrap;
	}

	.top-actions {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex-shrink: 0;
	}

	.status-pill {
		display: none;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-pill);
		background: var(--color-bg-subtle);
	}

	.theme-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		min-block-size: 2rem;
		padding-inline: var(--space-2-5);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-subtle);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.theme-btn:hover {
		background: var(--color-bg);
		color: var(--color-fg);
	}

	.canvas-sheet {
		box-sizing: border-box;
		flex: 1 1 auto;
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		padding: var(--space-3-5);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1.5rem 1.5rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sheet-sm);
		box-shadow: var(--shadow-sheet);
	}

	.bento-grid {
		flex: 1 1 auto;
		min-inline-size: 0;
		inline-size: min(100%, 84rem);
		margin-inline: auto;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3-5);
	}

	.tile-slot {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
	}

	.tile-slot > :global(*) {
		flex: 1 1 auto;
	}

	.tile {
		box-sizing: border-box;
		min-inline-size: 0;
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--space-4);
	}

	.hero-tile {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: var(--space-4);
		padding: calc(var(--space-4) * 1.25);
	}

	.hero-copy {
		display: grid;
		gap: var(--space-2-5);
	}

	h1 {
		margin: 0;
		font-size: clamp(1.75rem, 1.35rem + 1.5vw, 2.5rem);
		font-weight: 650;
		line-height: 1.12;
		letter-spacing: -0.025em;
		color: var(--color-fg);
		text-wrap: balance;
	}

	.lead {
		margin: 0;
		max-inline-size: 44ch;
		font-size: var(--text-base);
		line-height: 1.5;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.hero-cta-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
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
		gap: var(--space-2);
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		padding-block: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg);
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

	.input-strip {
		margin: 0;
		padding: 0;
		padding-block-start: var(--space-3);
		border-block-start: 1px solid var(--color-border-subtle);
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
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

	.shortcuts-tile {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.shortcuts-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.shortcuts-sub {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.shortcut-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: var(--space-1-5);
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
		gap: var(--space-2);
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
		gap: var(--space-1-5) var(--space-2-5);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.persist-note {
		font-family: var(--font-mono);
		color: var(--color-fg-muted);
	}

	@media (min-width: 40rem) {
		.brand-divider,
		.brand-caption,
		.status-pill {
			display: inline-block;
		}
	}

	@media (min-width: 68rem) {
		.site-shell {
			block-size: 100dvh;
			min-block-size: 46rem;
		}

		.canvas-sheet {
			border-radius: var(--radius-sheet);
			padding: var(--space-4);
			overflow: auto;
		}

		.bento-grid {
			grid-template-columns: repeat(12, minmax(0, 1fr));
			grid-template-rows: minmax(0, 1.05fr) minmax(0, 0.95fr) auto;
		}

		.hero-tile {
			grid-column: span 5;
		}

		.demo-slot {
			grid-column: span 7;
		}

		.chain-slot {
			grid-column: span 4;
		}

		.simple-slot {
			grid-column: span 4;
		}

		.engine-slot {
			grid-column: span 4;
		}

		.shortcuts-tile {
			grid-column: span 12;
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-3);
			padding-block: var(--space-2-5);
			padding-inline: var(--space-3-5);
		}

		.shortcuts-tile .shortcuts-head {
			flex-shrink: 0;
		}

		.shortcuts-tile .shortcut-list {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-1-5);
		}

		.shortcuts-tile .shortcuts-foot {
			margin-block-start: 0;
			padding-block-start: 0;
			border-block-start: 0;
			flex-shrink: 0;
		}
	}
</style>
