<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import BrandMark from '#lib/components/shared/BrandMark.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';

	const status = $derived(page.status || 404);
	const isNotFound = $derived(status === 404);
	const heading = $derived(isNotFound ? 'Page not found' : 'Something went wrong');
	const message = $derived(
		isNotFound
			? "This page doesn't exist on Deriv. Head back to the math canvas or quick OCR mode."
			: page.error?.message ||
					'An unexpected error occurred. Head back to the math canvas or quick OCR mode.'
	);
</script>

<svelte:head>
	<title>{status} — Deriv</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="error-page">
	<section class="error-content" aria-labelledby="error-heading">
		<a class="brand-link" href={resolve('/')} aria-label="Deriv home">
			<BrandMark />
		</a>

		<p class="error-status">HTTP {status}</p>
		<h1 id="error-heading" class="error-heading">{heading}</h1>
		<p class="error-message">{message}</p>

		<nav class="error-actions" aria-label="Return to Deriv">
			<a class="ui-btn ui-btn-primary error-action" href={resolve('/')}>
				<Icon name="write" size={16} />
				<span>Canvas Mode</span>
			</a>
			<a class="ui-btn error-action" href={resolve('/simple')}>
				<Icon name="camera" size={16} />
				<span>Quick OCR</span>
			</a>
		</nav>
	</section>
</main>

<style>
	.error-page {
		min-block-size: 100dvh;
		display: grid;
		place-items: center;
		padding-block: var(--md-sys-space-6);
		padding-inline: var(--md-sys-space-4);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
	}

	.error-content {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--md-sys-space-3);
		inline-size: min(100%, 30rem);
	}

	.brand-link {
		display: inline-flex;
		align-items: center;
		margin-block-end: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
		text-decoration: none;
	}

	.brand-link :global(.brand-mark) {
		padding-inline-start: 0;
		inline-size: auto;
	}

	.error-status {
		margin: 0;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--md-sys-color-on-surface-subtle);
	}

	.error-heading {
		margin: 0;
		font-size: clamp(1.5rem, 1.2rem + 1.5vw, 2.25rem);
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.02em;
		text-wrap: balance;
		color: var(--md-sys-color-on-surface);
	}

	.error-message {
		margin: 0;
		max-inline-size: 46ch;
		font-size: var(--text-base);
		line-height: var(--leading-normal);
		text-wrap: pretty;
		color: var(--md-sys-color-on-surface-variant);
	}

	.error-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--md-sys-space-2-5);
		margin-block-start: var(--md-sys-space-3);
	}

	.error-action {
		min-block-size: 3rem;
		padding-inline: var(--md-sys-space-4);
	}
</style>
