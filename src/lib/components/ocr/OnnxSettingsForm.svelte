<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';
	import type { OnnxModelCacheStore } from '#lib/ocr/cache-store.svelte.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OnnxDevicePreference } from '#lib/ocr/onnx-protocol.ts';

	interface Props {
		settings: OcrSettingsStore;
		cache: OnnxModelCacheStore;
		onFlushCache: () => Promise<void> | void;
	}

	let { settings, cache, onFlushCache }: Props = $props();

	function getDeviceHint(preference: OnnxDevicePreference): string {
		if (preference === 'wasm') {
			return 'Forces CPU execution via WebAssembly.';
		}
		if (preference === 'webgpu') {
			const hasWebGpuApi = typeof navigator !== 'undefined' && 'gpu' in navigator;
			return hasWebGpuApi
				? 'Prefers WebGPU acceleration with automatic WASM fallback.'
				: 'WebGPU is unavailable in this browser; falls back to WASM.';
		}
		return 'Uses WebGPU for fp16/fp32 models when supported, with automatic WASM fallback.';
	}

	const deviceHint = $derived(getDeviceHint(settings.onnxDevicePreference));

	function selectOnnxPreset(presetId: string): void {
		if (settings.onnxPresetId === presetId) return;
		settings.setOnnxPresetId(presetId);
		const warning = settings.selectedOnnxPreset.warning;
		if (warning) {
			announcePolite(warning);
		}
	}

	function selectOnnxDevicePreference(preference: OnnxDevicePreference): void {
		if (settings.onnxDevicePreference === preference) return;
		settings.setOnnxDevicePreference(preference);
		announcePolite(getDeviceHint(preference));
	}

	$effect(() => {
		void cache.refreshCacheStatus();
	});
</script>

<div class="ui-field field">
	<span id="onnx-model-label">In-Browser ONNX Model</span>
	<div
		class="model-radio-list"
		role="radiogroup"
		aria-labelledby="onnx-model-label"
		aria-describedby={settings.selectedOnnxPreset.warning ? 'onnx-model-warning' : undefined}
	>
		{#each cache.presetItems as preset, index (preset.id)}
			{@const isSelected = settings.onnxPresetId === preset.id}
			<button
				type="button"
				role="radio"
				aria-checked={isSelected}
				tabindex={isSelected ? 0 : -1}
				class={['model-radio-option', { active: isSelected, cached: preset.cached }]}
				onclick={() => selectOnnxPreset(preset.id)}
				onkeydown={(e) =>
					handleRovingKeydown(e, {
						currentIndex: index,
						count: cache.presetItems.length,
						orientation: 'vertical',
						onSelect: (next) => {
							selectOnnxPreset(cache.presetItems[next].id);
						}
					})}
			>
				<span class="model-option-main">
					<span class="model-option-name">{preset.name}</span>
					<span class="model-option-tagline">{preset.tagline}</span>
				</span>
				{#if preset.cached}
					<span class="ui-badge cache-badge cached">
						<Icon name="check" size={12} />
						<span>{preset.badgeLabel}</span>
					</span>
				{:else}
					<span class="ui-badge cache-badge uncached">
						<Icon name="download" size={12} />
						<span>{preset.badgeLabel}</span>
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
{#if settings.selectedOnnxPreset.warning}
	<p id="onnx-model-warning" class="ui-note note note-warning" role="note">
		<Icon name="alert-circle" size={14} class="note-icon" />
		<span>{settings.selectedOnnxPreset.warning}</span>
	</p>
{/if}
<div class="ui-field field">
	<span id="onnx-device-label">Execution Backend</span>
	<div
		class="ui-segmented segmented-grid-3"
		role="radiogroup"
		aria-labelledby="onnx-device-label"
		aria-describedby="onnx-device-hint"
	>
		{#each settings.onnxDeviceOptions as option, index (option.id)}
			<button
				type="button"
				role="radio"
				aria-checked={settings.onnxDevicePreference === option.id}
				tabindex={settings.onnxDevicePreference === option.id ? 0 : -1}
				class={['ui-segmented-btn', { active: settings.onnxDevicePreference === option.id }]}
				onclick={() => selectOnnxDevicePreference(option.id)}
				onkeydown={(e) =>
					handleRovingKeydown(e, {
						currentIndex: index,
						count: settings.onnxDeviceOptions.length,
						orientation: 'horizontal',
						onSelect: (next) => {
							selectOnnxDevicePreference(settings.onnxDeviceOptions[next].id);
						}
					})}
			>
				{option.label}
			</button>
		{/each}
	</div>
	<p id="onnx-device-hint" class="ui-hint">{deviceHint}</p>
</div>
<div class="ui-row">
	<p class={['ui-note', 'note', { 'note-cached': cache.cachedModelCount > 0 }]}>
		{cache.cacheSummaryNote}
	</p>
	<button
		type="button"
		class="ui-btn ui-btn-sm ui-btn-danger flush-cache-btn"
		disabled={cache.flushCacheDisabled}
		onclick={() => void onFlushCache()}
		aria-label="Flush cache"
	>
		<Icon name="trash-2" size={14} />
		<span>Flush cache</span>
	</button>
</div>

<style>
	.field {
		font-size: var(--text-sm);
		font-weight: 500;
	}

	.model-radio-list {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1-5);
	}

	.model-radio-option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		inline-size: 100%;
		box-sizing: border-box;
		padding-block: var(--md-sys-space-3);
		padding-inline: var(--md-sys-space-3);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-medium);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface);
		text-align: start;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.model-radio-option:hover:not(.active) {
		background: var(--md-sys-color-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.model-radio-option.active {
		border-color: var(--md-sys-color-primary);
		background: var(--md-sys-color-surface);
		box-shadow: inset 0 0 0 1px var(--md-sys-color-primary);
	}

	.model-option-main {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-0-5);
		min-inline-size: 0;
	}

	.model-option-name {
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		color: var(--md-sys-color-on-surface);
	}

	.model-option-tagline {
		font-size: var(--text-xs);
		font-weight: 400;
		line-height: var(--leading-tight);
		color: var(--md-sys-color-on-surface-variant);
	}

	.cache-badge.cached {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
		border: 1px solid color-mix(in oklch, var(--md-sys-color-success) 28%, transparent);
	}

	.cache-badge.uncached {
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
		border: 1px solid var(--md-sys-color-outline-variant);
	}

	.segmented-grid-3 {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}

	.ui-row .note {
		flex: 1;
	}

	.note.note-cached {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
	}

	.note.note-warning {
		display: flex;
		align-items: flex-start;
		gap: var(--md-sys-space-2);
		color: var(--md-sys-color-warning);
		background: var(--md-sys-color-warning-container);
		border: 1px solid color-mix(in oklch, var(--md-sys-color-warning) 28%, transparent);
	}

	.note.note-warning :global(.note-icon) {
		flex-shrink: 0;
		margin-block-start: 0.125rem;
	}

	.flush-cache-btn {
		padding-block: var(--md-sys-space-1-5);
		flex-shrink: 0;
	}

	.flush-cache-btn:not(:hover:not(:disabled)) {
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
	}
</style>
