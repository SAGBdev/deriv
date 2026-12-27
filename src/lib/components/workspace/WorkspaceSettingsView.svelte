<script lang="ts">
	import type { Snippet } from 'svelte';
	import type OcrSettingsPanelComponent from '#lib/components/ocr/OcrSettingsPanel.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { ClearCacheResult } from '#lib/ocr/cache.ts';
	import type { OnnxModelCacheStore } from '#lib/ocr/cache-store.svelte.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';

	interface Props {
		panel: typeof OcrSettingsPanelComponent;
		ocrSettings: OcrSettingsStore;
		ocrCache: OnnxModelCacheStore;
		onFlushCache: () => Promise<ClearCacheResult | void> | ClearCacheResult | void;
		singleKeyShortcuts: boolean;
		headerActions?: Snippet;
		onClose: () => void;
		onProviderChange: () => void;
		onToggleSingleKeyShortcuts?: () => void;
		onRequestClearAllData: () => void;
	}

	let {
		panel: OcrSettingsPanel,
		ocrSettings,
		ocrCache,
		onFlushCache,
		singleKeyShortcuts,
		headerActions,
		onClose,
		onProviderChange,
		onToggleSingleKeyShortcuts,
		onRequestClearAllData
	}: Props = $props();
</script>

<OcrSettingsPanel
	settings={ocrSettings}
	cache={ocrCache}
	{onFlushCache}
	scopeHint="Global default for new captures. You can override individual captures from the inspector."
	{headerActions}
	{onClose}
	{onProviderChange}
>
	{#snippet extraSections()}
		{#if onToggleSingleKeyShortcuts}
			<section class="shortcuts-section" aria-labelledby="keyboard-shortcuts-heading">
				<div class="shortcut-row">
					<div class="shortcut-copy">
						<span id="keyboard-shortcuts-heading" class="shortcut-label">
							Single-key shortcuts
						</span>
						<p class="ui-hint">
							Allow unmodified keys (<kbd>W</kbd>, <kbd>E</kbd>, <kbd>C</kbd>, <kbd>S</kbd>,
							<kbd>X</kbd>) on the canvas. <kbd>Ctrl+Z</kbd> and <kbd>Del</kbd> stay enabled.
						</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={singleKeyShortcuts}
						aria-labelledby="keyboard-shortcuts-heading"
						class={['toggle-switch', { on: singleKeyShortcuts }]}
						onclick={onToggleSingleKeyShortcuts}
					>
						<span class="toggle-thumb" aria-hidden="true"></span>
					</button>
				</div>
			</section>
		{/if}
	{/snippet}
	{#snippet footer()}
		<div class="ui-row">
			<p class="ui-note settings-note">
				All canvas data, screenshots (10 MB cap), and settings stay in this browser.
			</p>
			<button
				type="button"
				class="ui-btn ui-btn-sm ui-btn-danger clear-all-btn"
				onclick={onRequestClearAllData}
				aria-label="Clear all data"
			>
				<Icon name="trash-2" size={14} />
				<span>Clear all data</span>
			</button>
		</div>
	{/snippet}
</OcrSettingsPanel>

<style>
	.shortcuts-section {
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		padding-block-start: var(--md-sys-space-3);
	}

	.shortcut-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--md-sys-space-3);
	}

	.shortcut-copy {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
		min-inline-size: 0;
	}

	.shortcut-label {
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--md-sys-color-on-surface);
	}

	.toggle-switch {
		position: relative;
		flex-shrink: 0;
		inline-size: max(2.25rem, 36px);
		block-size: max(1.5rem, 24px);
		padding: 2px;
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-surface-container-high);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.toggle-switch:hover:not(.on) {
		border-color: var(--md-sys-color-outline-strong);
	}

	.toggle-switch.on {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
	}

	.toggle-thumb {
		inline-size: 0.9375rem;
		block-size: 0.9375rem;
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-on-surface-subtle);
		transform: translateX(0);
		transition: transform var(--motion) ease;
	}

	.toggle-switch.on .toggle-thumb {
		background: var(--md-sys-color-on-primary);
		transform: translateX(0.875rem);
	}

	.settings-note {
		flex: 1;
	}

	.clear-all-btn {
		padding-block: var(--md-sys-space-1-5);
		flex-shrink: 0;
	}

	.clear-all-btn:not(:hover:not(:disabled)) {
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
	}
</style>
