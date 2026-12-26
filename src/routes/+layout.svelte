<script lang="ts">
	import { onMount } from 'svelte';
	import '#lib/styles/index.css';
	import { provideFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import favicon from '#lib/assets/favicon.svg';
	import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';
	import { themeStore } from '#lib/theme.svelte.ts';
	import type { LayoutProps } from './$types';

	const INTER_FONT_STYLESHEET =
		'https://fonts.googleapis.com/css2?family=Inter:opsz,wght@14..32,400..700&display=swap';
	const THEME_COLORS = {
		light: '#ece9e3',
		dark: '#181715'
	} as const;

	let { children }: LayoutProps = $props();

	provideFocusRegistry();

	$effect(() => {
		const resolved = themeStore.resolvedTheme;
		document.documentElement.dataset.theme = resolved;
		const color = THEME_COLORS[resolved];
		const themeMetas = document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
		for (const meta of themeMetas) {
			meta.content = color;
		}
	});

	$effect(() => themeStore.subscribeSystemPreference());

	onMount(() => {
		if (document.querySelector(`link[rel="stylesheet"][href="${INTER_FONT_STYLESHEET}"]`)) {
			return;
		}
		const preloaded = document.querySelector<HTMLLinkElement>(
			`link[rel="preload"][as="style"][href="${INTER_FONT_STYLESHEET}"]`
		);
		if (preloaded) {
			preloaded.rel = 'stylesheet';
			preloaded.removeAttribute('as');
			return;
		}
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = INTER_FONT_STYLESHEET;
		document.head.append(link);
	});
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
<Toast />
{@render children()}
