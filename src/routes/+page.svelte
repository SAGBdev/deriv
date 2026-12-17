<script lang="ts">
	import { resolve } from '$app/paths';
	import BrandMark from '#lib/components/workspace/BrandMark.svelte';
</script>

<svelte:head>
	<title>Deriv — Infinite Math Scratchpad</title>
	<meta
		name="description"
		content="Client-side infinite math canvas with handwritten derivation capture, multi-provider math OCR, and KaTeX rendering."
	/>
</svelte:head>

<main class="landing">
	<section class="hero" aria-labelledby="landing-title">
		<div class="brand">
			<BrandMark />
		</div>
		<h1 id="landing-title">Write math freely. Turn ink into LaTeX locally.</h1>
		<p class="lead">
			Deriv is a client-side infinite math canvas with handwritten derivation capture, in-browser
			ONNX, local Ollama, and BYOK math OCR, plus instant KaTeX rendering.
		</p>
		<div class="actions">
			<a class="cta" href={resolve('/app')}>Open canvas</a>
		</div>
	</section>
</main>

<style>
	.landing {
		min-block-size: 100dvb;
		display: grid;
		place-items: center;
		padding-inline: var(--space-4);
		padding-block: calc(var(--space-4) * 3);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: calc(var(--space-4) * 1.5) calc(var(--space-4) * 1.5);
	}

	.hero {
		inline-size: min(100%, 42rem);
		display: grid;
		gap: var(--space-4);
		padding: calc(var(--space-4) * 2);
		background-color: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sheet);
		box-shadow: var(--shadow-sheet);
	}

	.brand {
		display: flex;
		align-items: center;
	}

	h1 {
		margin: 0;
		font-size: clamp(1.75rem, 1.25rem + 2.2vw, 2.75rem);
		line-height: var(--leading-tight);
		letter-spacing: -0.02em;
		color: var(--color-fg);
		text-wrap: balance;
	}

	.lead {
		margin: 0;
		max-inline-size: 56ch;
		font-size: var(--text-base);
		line-height: var(--leading-normal);
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		padding-block-start: var(--space-2);
	}

	.cta {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 2.75rem;
		padding-inline: calc(var(--space-4) * 1.25);
		padding-block: var(--space-2-5);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-md);
		background-color: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-base);
		font-weight: 500;
		text-decoration: none;
		transition:
			opacity var(--motion) ease,
			transform var(--motion) ease;
	}

	.cta:hover {
		opacity: 0.9;
	}

	.cta:active {
		transform: translateY(1px);
	}
</style>
