<script lang="ts">
	import type { Snippet } from 'svelte';
	import { formatByteSize } from '#lib/ocr/cache.ts';
	import {
		getOllamaOriginExample,
		OCR_PROVIDER_LABELS,
		ONNX_MODEL_PRESETS,
		type ByokVendor,
		type OnnxDevicePreference
	} from '#lib/ocr/metadata.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrProviderId } from '#lib/ocr/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	interface Props {
		settings: OcrSettingsStore;
		scopeHint?: string;
		onClose: () => void;
		onProviderChange?: () => void;
		headerActions?: Snippet;
		extraSections?: Snippet;
		footer?: Snippet;
	}

	let {
		settings,
		scopeHint,
		onClose,
		onProviderChange,
		headerActions,
		extraSections,
		footer
	}: Props = $props();

	const BYOK_VENDORS: { id: ByokVendor; label: string }[] = [
		{ id: 'gemini', label: 'Google Gemini' },
		{ id: 'openai', label: 'OpenAI' }
	];

	const ONNX_DEVICE_OPTIONS: { id: OnnxDevicePreference; label: string }[] = [
		{ id: 'auto', label: 'Auto' },
		{ id: 'webgpu', label: 'WebGPU' },
		{ id: 'wasm', label: 'WASM' }
	];

	const ollamaOrigin = getOllamaOriginExample();

	const selectedOnnxPreset = $derived(
		ONNX_MODEL_PRESETS.find((preset) => preset.id === settings.onnxPresetId)
	);

	const hasWebGpuApi = typeof navigator !== 'undefined' && 'gpu' in navigator;

	const deviceHint = $derived.by(() => {
		if (settings.onnxDevicePreference === 'wasm') {
			return 'Forces CPU execution via WebAssembly.';
		}
		if (settings.onnxDevicePreference === 'webgpu') {
			return hasWebGpuApi
				? 'Prefers WebGPU acceleration with automatic WASM fallback.'
				: 'WebGPU is unavailable in this browser; falls back to WASM.';
		}
		return 'Uses WebGPU for fp16/fp32 models when supported, with automatic WASM fallback.';
	});

	const cacheSummaryNote = $derived.by(() => {
		if (!settings.cacheSupported) {
			return 'Browser Cache API unavailable on this origin.';
		}
		if (settings.cachedModelCount > 0) {
			const sizePart =
				settings.totalCachedBytes > 0 ? ` (${formatByteSize(settings.totalCachedBytes)})` : '';
			return `${settings.cachedModelCount} of ${ONNX_MODEL_PRESETS.length} models cached in browser${sizePart} · Ready offline.`;
		}
		return 'No models cached yet. Downloads once to your browser cache on first run.';
	});

	const flushDisabled = $derived(
		!settings.cacheSupported || (settings.cacheChecked && settings.cachedModelCount === 0)
	);

	$effect(() => {
		if (settings.activeProviderId === 'onnx-worker') {
			void settings.refreshCacheStatus();
		}
	});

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
				<option value="onnx-worker">{OCR_PROVIDER_LABELS['onnx-worker']}</option>
				<option value="ollama">{OCR_PROVIDER_LABELS.ollama}</option>
				<option value="byok">{OCR_PROVIDER_LABELS.byok}</option>
			</select>
		</label>

		{#if settings.activeProviderId === 'onnx-worker'}
			<div class="ui-field field">
				<span id="onnx-model-label">In-Browser ONNX Model</span>
				<div class="model-radio-list" role="radiogroup" aria-labelledby="onnx-model-label">
					{#each ONNX_MODEL_PRESETS as preset, index (preset.id)}
						{@const isSelected = settings.onnxPresetId === preset.id}
						{@const cacheEntry = settings.getPresetCacheEntry(preset.id)}
						{@const isCached = cacheEntry?.cached ?? false}
						<button
							type="button"
							role="radio"
							aria-checked={isSelected}
							tabindex={isSelected ? 0 : -1}
							class={['model-radio-option', { active: isSelected, cached: isCached }]}
							onclick={() => settings.setOnnxPresetId(preset.id)}
							onkeydown={(e) =>
								handleRovingKeydown(e, {
									currentIndex: index,
									count: ONNX_MODEL_PRESETS.length,
									orientation: 'vertical',
									onSelect: (next) => {
										settings.setOnnxPresetId(ONNX_MODEL_PRESETS[next].id);
									}
								})}
						>
							<span class="model-option-main">
								<span class="model-option-name">{preset.name}</span>
								<span class="model-option-tagline">{preset.tagline}</span>
							</span>
							{#if isCached}
								<span class="ui-badge cache-badge cached">
									<Icon name="check" size={12} />
									<span>
										Cached · {cacheEntry && cacheEntry.bytes > 0
											? formatByteSize(cacheEntry.bytes)
											: preset.sizeHint}
									</span>
								</span>
							{:else}
								<span class="ui-badge cache-badge uncached">
									<Icon name="download" size={12} />
									<span>{preset.sizeHint}</span>
								</span>
							{/if}
						</button>
					{/each}
				</div>
			</div>
			{#if selectedOnnxPreset?.warning}
				<p class="note note-warning" role="note">
					<Icon name="alert-circle" size={14} class="note-icon" />
					<span>{selectedOnnxPreset.warning}</span>
				</p>
			{/if}
			<div class="ui-field field">
				<span id="onnx-device-label">Execution Backend</span>
				<div
					class="ui-segmented segmented-grid-3"
					role="radiogroup"
					aria-labelledby="onnx-device-label"
				>
					{#each ONNX_DEVICE_OPTIONS as option, index (option.id)}
						<button
							type="button"
							role="radio"
							aria-checked={settings.onnxDevicePreference === option.id}
							tabindex={settings.onnxDevicePreference === option.id ? 0 : -1}
							class={['ui-segmented-btn', { active: settings.onnxDevicePreference === option.id }]}
							onclick={() => settings.setOnnxDevicePreference(option.id)}
							onkeydown={(e) =>
								handleRovingKeydown(e, {
									currentIndex: index,
									count: ONNX_DEVICE_OPTIONS.length,
									orientation: 'horizontal',
									onSelect: (next) => {
										settings.setOnnxDevicePreference(ONNX_DEVICE_OPTIONS[next].id);
									}
								})}
						>
							{option.label}
						</button>
					{/each}
				</div>
				<p class="ui-hint">{deviceHint}</p>
			</div>
			<div class="ui-row">
				<p class={['note', { 'note-cached': settings.cachedModelCount > 0 }]}>
					{cacheSummaryNote}
				</p>
				<button
					type="button"
					class="ui-btn ui-btn-sm ui-btn-danger flush-cache-btn"
					disabled={flushDisabled}
					onclick={() => void settings.flushCache()}
					aria-label="Flush cache"
				>
					<Icon name="trash-2" size={14} />
					<span>Flush cache</span>
				</button>
			</div>
		{:else if settings.activeProviderId === 'ollama'}
			<label class="ui-field field">
				<span>Ollama Base URL</span>
				<input
					class="ui-input"
					type="url"
					value={settings.ollamaUrl}
					oninput={(e) => settings.setOllamaUrl(e.currentTarget.value)}
					placeholder="http://localhost:11434"
				/>
			</label>
			<label class="ui-field field">
				<span>Model Name</span>
				<input
					class="ui-input"
					type="text"
					value={settings.ollamaModel}
					oninput={(e) => settings.setOllamaModel(e.currentTarget.value)}
					placeholder="qwen2.5vl"
				/>
			</label>
			<p class="note">
				Start Ollama with <code>OLLAMA_ORIGINS="{ollamaOrigin}"</code> so your browser can call localhost.
			</p>
		{:else if settings.activeProviderId === 'byok'}
			<div class="ui-field field">
				<span id="byok-vendor-label">Provider</span>
				<div
					class="ui-segmented segmented-grid"
					role="radiogroup"
					aria-labelledby="byok-vendor-label"
				>
					{#each BYOK_VENDORS as vendor, index (vendor.id)}
						<button
							type="button"
							role="radio"
							aria-checked={settings.byokVendor === vendor.id}
							tabindex={settings.byokVendor === vendor.id ? 0 : -1}
							class={['ui-segmented-btn', { active: settings.byokVendor === vendor.id }]}
							onclick={() => settings.setByokVendor(vendor.id)}
							onkeydown={(e) =>
								handleRovingKeydown(e, {
									currentIndex: index,
									count: BYOK_VENDORS.length,
									orientation: 'horizontal',
									onSelect: (next) => {
										settings.setByokVendor(BYOK_VENDORS[next].id);
									}
								})}
						>
							{vendor.label}
						</button>
					{/each}
				</div>
			</div>
			<label class="ui-field field">
				<span>API Key (stored locally in your browser)</span>
				<input
					class="ui-input"
					type="password"
					value={settings.byokApiKey}
					oninput={(e) => settings.setByokApiKey(e.currentTarget.value)}
					placeholder={settings.byokVendor === 'gemini' ? 'AIza…' : 'sk-…'}
					autocomplete="off"
				/>
			</label>
			<label class="ui-field field">
				<span>Model</span>
				<input
					class="ui-input"
					type="text"
					value={settings.byokModel}
					oninput={(e) => settings.setByokModel(e.currentTarget.value)}
				/>
			</label>
		{/if}

		{@render extraSections?.()}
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

	.field input,
	.field select {
		background: var(--md-sys-color-surface-container);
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

	.segmented-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.segmented-grid-3 {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}

	.settings-footer {
		flex-shrink: 0;
		padding-block: var(--md-sys-space-2-5);
		padding-inline: var(--md-sys-space-3-5);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface);
	}

	.ui-row .note {
		flex: 1;
	}

	.note {
		margin: 0;
		font-size: var(--text-xs);
		line-height: 1.4;
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-2-5);
		border-radius: var(--md-sys-shape-corner-small);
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
