<script lang="ts">
	import { resolve } from '$app/paths';
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import BrandMark from '#lib/components/shared/BrandMark.svelte';
	import type { ActiveModelCacheState } from '#lib/ocr/cache-store.svelte.ts';
	import type { ThemePreference } from '#lib/theme.ts';

	interface Props {
		activeModelSummary: string;
		activeModelCacheState?: ActiveModelCacheState;
		settingsOpen: boolean;
		themePref: ThemePreference;
		themeLabel: string;
		hasTurns: boolean;
		onOpenSettings: () => void;
		onCycleTheme: () => void;
		onClear: () => void;
	}

	let {
		activeModelSummary,
		activeModelCacheState = null,
		settingsOpen,
		themePref,
		themeLabel,
		hasTurns,
		onOpenSettings,
		onCycleTheme,
		onClear
	}: Props = $props();

	const focusRegistry = useFocusRegistry();

	const modelCacheSuffix = $derived(
		activeModelCacheState === 'cached'
			? ' · Cached in browser (ready offline)'
			: activeModelCacheState === 'uncached'
				? ' · Downloads on first use'
				: ''
	);
	const modelAriaLabel = $derived(
		activeModelCacheState === 'cached'
			? `OCR settings: ${activeModelSummary} (cached in browser)`
			: `OCR settings: ${activeModelSummary}`
	);

	const themeIcon = $derived(
		themePref === 'light' ? 'sun' : themePref === 'dark' ? 'moon' : 'sun-moon'
	);

	function handleClear() {
		onClear();
		void restoreFocusAfterTick(
			[
				focusTarget('simple-main'),
				focusTarget('simple-composer-btn'),
				focusTarget('simple-model-pill')
			],
			{ registry: focusRegistry }
		);
	}
</script>

<header class="simple-header">
	<div class="header-start">
		<a class="brand-link" href={resolve('/')} aria-label="Deriv home">
			<BrandMark />
		</a>
		<a class="ui-btn ui-btn-sm canvas-link" href={resolve('/')} aria-label="Open infinite canvas">
			<Icon name="write" size={14} />
			<span>Canvas</span>
		</a>
	</div>

	<div class="header-end">
		<button
			type="button"
			class={['ui-btn', 'ui-btn-sm', 'model-pill', { active: settingsOpen }]}
			{@attach focusRegistry?.attach('simple-model-pill')}
			onclick={onOpenSettings}
			aria-label={modelAriaLabel}
			aria-expanded={settingsOpen}
			aria-controls="ocr-settings-panel"
			title="OCR settings ({activeModelSummary}{modelCacheSuffix})"
		>
			<Icon name="sliders" size={14} />
			<span class="model-pill-label">{activeModelSummary}</span>
			{#if activeModelCacheState === 'cached'}
				<span class="ui-status-dot cache-dot" aria-hidden="true"></span>
			{/if}
		</button>

		<button
			type="button"
			class="ui-btn-icon icon-btn"
			onclick={onCycleTheme}
			aria-label="Theme: {themeLabel}"
			title="Theme: {themeLabel} (click to switch)"
		>
			<Icon name={themeIcon} size={16} />
		</button>

		{#if hasTurns}
			<button
				type="button"
				class="ui-btn-icon ui-btn-danger clear-btn"
				onclick={handleClear}
				aria-label="Clear conversation"
				title="Clear conversation"
			>
				<Icon name="trash-2" size={15} />
				<span class="clear-label">Clear</span>
			</button>
		{/if}
	</div>
</header>

<style>
	.simple-header {
		position: sticky;
		inset-block-start: 0;
		z-index: var(--z-chrome);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-3);
		padding-inline: var(--md-sys-space-4);
		background: color-mix(in oklch, var(--md-sys-color-surface-dim) 92%, transparent);
		backdrop-filter: blur(10px);
		border-block-end: 1px solid var(--md-sys-color-outline-variant);
		flex-shrink: 0;
	}

	.header-start,
	.header-end {
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		min-inline-size: 0;
		max-inline-size: 100%;
	}

	.brand-link {
		display: inline-flex;
		align-items: center;
		text-decoration: none;
		border-radius: var(--md-sys-shape-corner-small);
		flex-shrink: 0;
	}

	.brand-link :global(.brand-mark) {
		padding-inline-start: 0;
		inline-size: auto;
	}

	.canvas-link {
		gap: var(--md-sys-space-1);
		min-block-size: 2.25rem;
		padding-inline: var(--md-sys-space-3);
		background: var(--md-sys-color-surface-container-lowest);
		color: var(--md-sys-color-on-surface-variant);
	}

	.canvas-link:hover {
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.model-pill {
		flex: 0 1 auto;
		min-inline-size: 0;
		min-block-size: 2.25rem;
		max-inline-size: 11rem;
		padding-inline: var(--md-sys-space-3);
		background: var(--md-sys-color-surface-container-lowest);
	}

	.model-pill > :global(svg) {
		flex-shrink: 0;
	}

	.model-pill:hover:not(.active) {
		background: var(--md-sys-color-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.model-pill.active {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	.model-pill-label {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.model-pill.active .cache-dot {
		background: var(--md-sys-color-on-primary);
	}

	.icon-btn,
	.clear-btn {
		gap: var(--md-sys-space-1);
		min-inline-size: 2rem;
		min-block-size: 2rem;
		padding-inline: var(--md-sys-space-1-5);
		font-size: var(--text-xs);
		font-weight: 500;
		flex-shrink: 0;
	}

	.clear-label {
		display: none;
	}

	@media (min-width: 30rem) {
		.model-pill {
			max-inline-size: 15rem;
		}

		.clear-btn {
			padding-inline: var(--md-sys-space-2-5);
		}

		.clear-label {
			display: inline;
		}
	}

	@media (max-height: 30rem) {
		.simple-header {
			position: static;
		}
	}
</style>
