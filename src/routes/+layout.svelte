<script lang="ts">
	import '#lib/styles/tokens.css';
	import favicon from '#lib/assets/favicon.svg';
	import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" type="image/svg+xml" href={favicon} />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Deriv" />
	<meta property="og:url" content="https://deriv.sagb.dev" />
	<meta property="og:title" content="Deriv — Infinite Math Scratchpad &amp; Quick OCR" />
	<meta
		property="og:description"
		content="Write math freely or snap a photo. Instant KaTeX-rendered LaTeX powered by in-browser ONNX, Ollama, or BYOK — zero login required."
	/>
	<meta property="og:image" content="https://deriv.sagb.dev/og-image.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta
		property="og:image:alt"
		content="Deriv — Infinite math scratchpad and mobile-first quick OCR with live KaTeX"
	/>
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content="Deriv — Infinite Math Scratchpad &amp; Quick OCR" />
	<meta
		name="twitter:description"
		content="Write math freely or snap a photo. Instant KaTeX-rendered LaTeX powered by in-browser ONNX, Ollama, or BYOK — zero login required."
	/>
	<meta name="twitter:image" content="https://deriv.sagb.dev/og-image.png" />
</svelte:head>

<LiveAnnouncer />
{@render children()}
