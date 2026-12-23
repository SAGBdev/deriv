<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ByokVendor } from '#lib/ocr/byok.ts';
	import { formatByteSize } from '#lib/ocr/cache.ts';
	import { getOllamaOriginExample } from '#lib/ocr/ollama.ts';
	import { ONNX_MODEL_PRESETS } from '#lib/ocr/onnx.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrProviderId } from '#lib/ocr/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	interface Props {
		settings: OcrSettingsStore;
		docked?: boolean;
		scopeHint?: string;
		onClose: () => void;
		onProviderChange?: () => void;
		headerActions?: Snippet;
		extraSections?: Snippet;
		footer?: Snippet;
	}

	let {
		settings,
		docked = false,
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

	const ollamaOrigin = getOllamaOriginExample();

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

<svelte:element
	this={docked ? 'div' : 'aside'}
	id="ocr-settings-panel"
	class={['settings-panel', { docked }]}
	aria-labelledby={docked ? undefined : 'ocr-settings-title'}
	tabindex="-1"
	{@attach attachPanel}
>
	<div class="settings-body">
		<div class="popover-header">
			<h2 id="ocr-settings-title" class="popover-title">OCR Settings</h2>
			<div class="popover-header-actions">
				{@render headerActions?.()}
				<button type="button" class="close-btn" onclick={onClose} aria-label="Close settings">
					<Icon name="x" />
				</button>
			</div>
		</div>

		{#if scopeHint}
			<p class="scope-hint">{scopeHint}</p>
		{/if}

		<label class="field">
			<span>Default OCR Provider</span>
			<select
				aria-label="Default OCR provider"
				value={settings.activeProviderId}
				onchange={(e) => {
					settings.setProviderId(e.currentTarget.value as OcrProviderId);
					onProviderChange?.();
				}}
			>
				<option value="onnx-worker">{settings.providers['onnx-worker'].label}</option>
				<option value="ollama">{settings.providers.ollama.label}</option>
				<option value="byok">{settings.providers.byok.label}</option>
				{#if settings.allowMockProvider}
					<option value="mock">{settings.providers.mock.label}</option>
				{/if}
			</select>
		</label>

		{#if settings.activeProviderId === 'onnx-worker'}
			<div class="field">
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
								<span class="cache-badge cached">
									<Icon name="check" size={12} />
									<span>
										Cached · {cacheEntry && cacheEntry.bytes > 0
											? formatByteSize(cacheEntry.bytes)
											: preset.sizeHint}
									</span>
								</span>
							{:else}
								<span class="cache-badge uncached">
									<Icon name="download" size={12} />
									<span>{preset.sizeHint}</span>
								</span>
							{/if}
						</button>
					{/each}
				</div>
			</div>
			<div class="cache-row">
				<p class={['note', { 'note-cached': settings.cachedModelCount > 0 }]}>
					{cacheSummaryNote}
				</p>
				<button
					type="button"
					class="flush-cache-btn"
					disabled={flushDisabled}
					onclick={() => void settings.flushCache()}
					aria-label="Flush cache"
				>
					<Icon name="trash-2" size={14} />
					<span>Flush cache</span>
				</button>
			</div>
		{:else if settings.activeProviderId === 'ollama'}
			<label class="field">
				<span>Ollama Base URL</span>
				<input
					type="url"
					value={settings.ollamaUrl}
					oninput={(e) => settings.setOllamaUrl(e.currentTarget.value)}
					placeholder="http://localhost:11434"
				/>
			</label>
			<label class="field">
				<span>Model Name</span>
				<input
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
			<div class="field">
				<span id="byok-vendor-label">Provider</span>
				<div class="segmented-group" role="radiogroup" aria-labelledby="byok-vendor-label">
					{#each BYOK_VENDORS as vendor, index (vendor.id)}
						<button
							type="button"
							role="radio"
							aria-checked={settings.byokVendor === vendor.id}
							tabindex={settings.byokVendor === vendor.id ? 0 : -1}
							class={['segmented-btn', { active: settings.byokVendor === vendor.id }]}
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
			<label class="field">
				<span>API Key (stored locally in your browser)</span>
				<input
					type="password"
					value={settings.byokApiKey}
					oninput={(e) => settings.setByokApiKey(e.currentTarget.value)}
					placeholder={settings.byokVendor === 'gemini' ? 'AIza…' : 'sk-…'}
					autocomplete="off"
				/>
			</label>
			<label class="field">
				<span>Model</span>
				<input
					type="text"
					value={settings.byokModel}
					oninput={(e) => settings.setByokModel(e.currentTarget.value)}
				/>
			</label>
		{:else}
			<p class="note">Mock OCR returns a sample integral for UI testing without any model.</p>
		{/if}

		{@render extraSections?.()}
	</div>

	{#if footer}
		<footer class="settings-footer">
			{@render footer()}
		</footer>
	{/if}
</svelte:element>

<style>
	.settings-panel {
		position: fixed;
		inset-block-start: 6rem;
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: 25;
		inline-size: 21.25rem;
		max-inline-size: calc(100vw - 1.5rem);
		background: var(--md-sys-color-surface-container);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-medium);
		box-shadow: var(--md-sys-elevation-level2);
		display: flex;
		flex-direction: column;
		user-select: text;
		overflow: hidden;
	}

	.settings-panel.docked {
		position: static;
		transform: none;
		z-index: auto;
		inline-size: 100%;
		max-inline-size: none;
		flex: 1 1 auto;
		min-block-size: 0;
		max-block-size: 100%;
		border: 0;
		border-radius: 0;
		box-shadow: none;
		background: transparent;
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

	.popover-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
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

	.scope-hint {
		margin: 0;
		font-size: var(--text-xs);
		line-height: 1.45;
		color: var(--md-sys-color-on-surface-variant);
		text-wrap: pretty;
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: var(--md-sys-space-1);
		border: 1px solid transparent;
		background: transparent;
		color: var(--md-sys-color-on-surface);
		border-radius: var(--md-sys-shape-corner-small);
		cursor: pointer;
	}

	.close-btn:hover {
		background: var(--md-sys-color-primary-container);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--md-sys-color-on-surface-variant);
	}

	.field input,
	.field select {
		inline-size: 100%;
		box-sizing: border-box;
		font-size: var(--text-sm);
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2-5);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface);
		transition: border-color var(--motion) ease;
	}

	.field input:hover,
	.field select:hover {
		border-color: var(--md-sys-color-outline-strong);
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

	.model-radio-option:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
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

	.cache-badge {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-full);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		white-space: nowrap;
		flex-shrink: 0;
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

	.segmented-group {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--md-sys-space-0-5);
		padding: var(--md-sys-space-0-5);
		border-radius: var(--md-sys-shape-corner-medium);
		border: 1px solid var(--md-sys-color-outline);
		background: var(--md-sys-color-surface-container-high);
		transition: border-color var(--motion) ease;
	}

	.segmented-group:hover {
		border-color: var(--md-sys-color-outline-strong);
	}

	.segmented-btn {
		border: 0;
		border-radius: var(--md-sys-shape-corner-small);
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.segmented-btn:hover:not(.active) {
		color: var(--md-sys-color-on-surface);
	}

	.segmented-btn.active {
		background: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	.segmented-btn:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
	}

	.cache-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
	}

	.settings-footer {
		flex-shrink: 0;
		padding-block: var(--md-sys-space-2-5);
		padding-inline: var(--md-sys-space-3-5);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface);
	}

	.cache-row .note {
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

	.flush-cache-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2-5);
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-full);
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
	}

	.flush-cache-btn:hover:not(:disabled) {
		color: var(--md-sys-color-error);
		background: var(--md-sys-color-error-container);
		border-color: var(--md-sys-color-outline-strong);
	}

	.flush-cache-btn:disabled {
		opacity: 0.48;
		cursor: not-allowed;
	}

	@media (min-width: 48rem) {
		.settings-panel:not(.docked) {
			inset-block-start: 50%;
			inset-inline-start: calc(
				var(--sidebar-width, var(--sidebar-width-wide)) + var(--md-sys-space-4)
			);
			transform: translateY(-50%);
		}
	}
</style>
