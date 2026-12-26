<script lang="ts">
	import type { Snippet } from 'svelte';
	import { isKatexLoaded, loadKatex, renderKatexResultSync } from '#lib/latex/katex.ts';
	import ScrollableMath from './ScrollableMath.svelte';

	interface Props {
		latex: string;
		label?: string;
		class?: string;
		scrollable?: boolean;
		errorId?: string;
		onErrorChange?: (error: string | null) => void;
		empty?: Snippet;
	}

	let {
		latex,
		label = 'Rendered math formula',
		class: className,
		scrollable = true,
		errorId,
		onErrorChange,
		empty
	}: Props = $props();

	let katexLoaded = $state(isKatexLoaded());

	$effect(() => {
		if (!latex.trim()) return;
		if (isKatexLoaded()) {
			katexLoaded = true;
			return;
		}
		let cancelled = false;
		void loadKatex()
			.then(() => {
				if (!cancelled) katexLoaded = true;
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});

	const renderResult = $derived.by(() => {
		void katexLoaded;
		return latex.trim() ? renderKatexResultSync(latex) : null;
	});
	const katexHtml = $derived(renderResult?.html ?? null);
	const parseError = $derived(renderResult?.error ?? null);

	$effect(() => {
		const err = parseError;
		onErrorChange?.(err);
		return () => {
			if (err !== null) {
				onErrorChange?.(null);
			}
		};
	});
</script>

{#snippet body()}
	{#if katexHtml}
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- rendered by KaTeX with trust: false -->
		{@html katexHtml}
	{:else if latex.trim()}
		<code class="katex-fallback">{latex}</code>
	{:else}
		{@render empty?.()}
	{/if}
{/snippet}

{#if scrollable}
	<ScrollableMath class={className} {label} error={parseError} {errorId} source={latex}>
		{@render body()}
	</ScrollableMath>
{:else}
	{@render body()}
{/if}

<style>
	.katex-fallback {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-variant);
		background: transparent;
		padding: 0;
	}
</style>
