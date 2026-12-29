<script lang="ts">
	import '@fontsource-variable/inter/opsz.css';
	import '#lib/styles/index.css';
	import { provideFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import favicon from '#lib/assets/favicon.svg';
	import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';
	import { THEME_COLORS } from '#lib/theme.ts';
	import { themeStore } from '#lib/theme.svelte.ts';
	import type { LayoutProps } from './$types';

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
</script>

<svelte:head>
	<link rel="icon" type="image/svg+xml" href={favicon} />
</svelte:head>

<LiveAnnouncer />
<Toast />
{@render children()}
