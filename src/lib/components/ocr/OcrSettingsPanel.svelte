<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { ClearCacheResult } from '#lib/ocr/cache.ts';
	import type { OnnxModelCacheStore } from '#lib/ocr/cache-store.svelte.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrProviderId } from '#lib/ocr/types.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';
	import ByokSettingsForm from './ByokSettingsForm.svelte';
	import OllamaSettingsForm from './OllamaSettingsForm.svelte';
	import OnnxSettingsForm from './OnnxSettingsForm.svelte';

	interface Props {
		settings: OcrSettingsStore;
		cache: OnnxModelCacheStore;
		onFlushCache: () => Promise<ClearCacheResult | void> | ClearCacheResult | void;
		scopeHint?: string;
		onClose: () => void;
		onProviderChange?: () => void;
		headerActions?: Snippet;
		extraSections?: Snippet;
		footer?: Snippet;
	}

	let {
		settings,
		cache,
		onFlushCache,
		scopeHint,
		onClose,
		onProviderChange,
		headerActions,
		extraSections,
		footer
	}: Props = $props();

	async function handleFlushCache(): Promise<void> {
		const result = await onFlushCache();
		if (!result) return;
		if (!result.supported) {
			toastStore.show('Cache API unavailable on this origin', { tone: 'error' });
			return;
		}
		if (result.deletedCaches.length === 0) {
			toastStore.show('Model cache is already empty', { tone: 'status' });
			return;
		}
		const count = result.deletedCaches.length;
		toastStore.show(`Flushed ${count} model cache${count > 1 ? 's' : ''}`, { tone: 'status' });
	}

	function attachPanel(panel: HTMLElement) {
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const candidates = panel.querySelectorAll<HTMLElement>(
			'select, input, button:not(.close-btn), [tabindex]:not([tabindex="-1"])'
		);
		const firstControl = Array.from(candidates).find(
			(el) => !el.closest('.popover-header-actions')
		);
		(firstControl ?? panel).focus();
		return () => {
			if (previousFocus?.isConnected) {
				previousFocus.focus();
			}
		};
	}
</script>

<div id="ocr-settings-panel" class="settings-panel" tabindex="-1" {@attach attachPanel}>
	<div class="settings-body">
		<div class="ui-panel-header popover-header">
			<h2 id="ocr-settings-title" class="popover-title">OCR Settings</h2>
			<div class="popover-header-actions">
				{@render headerActions?.()}
				<button
					type="button"
					class="ui-btn-icon close-btn"
					onclick={onClose}
					aria-label="Close settings"
				>
					<Icon name="x" />
				</button>
			</div>
		</div>

		{#if scopeHint}
			<p class="ui-hint">{scopeHint}</p>
		{/if}

		<label class="ui-field field">
			<span>Default OCR Provider</span>
			<select
				class="ui-input"
				aria-label="Default OCR provider"
				value={settings.activeProviderId}
				onchange={(e) => {
					settings.setProviderId(e.currentTarget.value as OcrProviderId);
					onProviderChange?.();
				}}
			>
				{#each settings.providerOptions as option (option.id)}
					<option value={option.id}>{option.label}</option>
				{/each}
			</select>
		</label>

		{#if settings.activeProviderId === 'onnx-worker'}
			<OnnxSettingsForm {settings} {cache} onFlushCache={handleFlushCache} />
		{:else if settings.activeProviderId === 'ollama'}
			<OllamaSettingsForm {settings} />
		{:else if settings.activeProviderId === 'byok'}
			<ByokSettingsForm {settings} />
		{/if}

		{@render extraSections?.()}

		<section class="about-section" aria-label="About Deriv">
			<p class="about-meta">
				<span>Deriv v{__APP_VERSION__}</span>
				<span aria-hidden="true">·</span>
				<span>AGPL-3.0</span>
				<span aria-hidden="true">·</span>
				<a
					class="about-link"
					href="https://github.com/SAGBdev/deriv"
					target="_blank"
					rel="noopener noreferrer"
				>
					Source on GitHub
				</a>
			</p>
			<p class="about-privacy">
				Canvas data and API keys stay in this browser. External requests go only to your chosen OCR
				provider or Hugging Face for model weights.
			</p>
		</section>
	</div>

	{#if footer}
		<footer class="settings-footer">
			{@render footer()}
		</footer>
	{/if}
</div>

<style>
	.settings-panel {
		inline-size: 100%;
		flex: 1 1 auto;
		min-block-size: 0;
		max-block-size: 100%;
		display: flex;
		flex-direction: column;
		user-select: text;
		overflow: hidden;
	}

	.settings-body {
		flex: 1 1 auto;
		min-block-size: 0;
		overflow-y: auto;
		padding: var(--md-sys-space-4);
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-4);
	}

	.popover-header-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-0-5);
	}

	.popover-title {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
		line-height: var(--leading-tight);
		letter-spacing: -0.015em;
	}

	.field {
		font-size: var(--text-sm);
		font-weight: 500;
	}

	.field select {
		background: var(--md-sys-color-surface-container);
	}

	.about-section {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
		padding-block-start: var(--md-sys-space-3);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		font-size: var(--text-xs);
		line-height: var(--leading-normal);
		color: var(--md-sys-color-on-surface-subtle);
	}

	.about-meta {
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		color: var(--md-sys-color-on-surface-variant);
	}

	.about-link {
		color: var(--md-sys-color-primary);
		text-decoration: underline;
		text-underline-offset: 2px;
		border-radius: var(--md-sys-shape-corner-extra-small);
	}

	.about-link:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 2px;
	}

	.about-privacy {
		margin: 0;
		text-wrap: pretty;
	}

	.settings-footer {
		flex-shrink: 0;
		padding-block: var(--md-sys-space-2-5);
		padding-inline: var(--md-sys-space-3-5);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface);
	}
</style>
