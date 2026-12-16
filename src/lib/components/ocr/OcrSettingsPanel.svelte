<script lang="ts">
	import type { ByokVendor } from '#lib/ocr/byok.ts';
	import { ONNX_MODEL_PRESETS } from '#lib/ocr/onnx.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrProviderId } from '#lib/ocr/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		settings: OcrSettingsStore;
		sidebarThin?: boolean;
		onClose: () => void;
		onProviderChange?: () => void;
		onRequestClearAllData?: () => void;
	}

	let {
		settings,
		sidebarThin = false,
		onClose,
		onProviderChange,
		onRequestClearAllData
	}: Props = $props();

	function attachPanel(panel: HTMLElement) {
		const previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const firstControl = panel.querySelector<HTMLElement>(
			'select, input, button:not(.close-btn), [tabindex]:not([tabindex="-1"])'
		);
		(firstControl ?? panel).focus();
		return () => {
			if (previousFocus?.isConnected) {
				previousFocus.focus();
			}
		};
	}
</script>

<aside
	id="ocr-settings-panel"
	class="settings-panel"
	data-sidebar-thin={sidebarThin || undefined}
	aria-labelledby="ocr-settings-title"
	tabindex="-1"
	{@attach attachPanel}
>
	<div class="popover-header">
		<h2 id="ocr-settings-title" class="popover-title">OCR Settings</h2>
		<button type="button" class="close-btn" onclick={onClose} aria-label="Close settings">
			<Icon name="x" />
		</button>
	</div>

	<p class="scope-hint">
		Global default for new captures. You can override individual captures from their popup.
	</p>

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
			<option value="mock">{settings.providers.mock.label}</option>
		</select>
	</label>

	{#if settings.activeProviderId === 'onnx-worker'}
		<label class="field">
			<span>In-Browser ONNX Model</span>
			<select
				aria-label="In-Browser ONNX model"
				value={settings.onnxPresetId}
				onchange={(e) => settings.setOnnxPresetId(e.currentTarget.value)}
			>
				{#each ONNX_MODEL_PRESETS as preset (preset.id)}
					<option value={preset.id}>{preset.label}</option>
				{/each}
			</select>
		</label>
		<div class="cache-row">
			<p class="note">Models download once to your browser cache.</p>
			<button
				type="button"
				class="flush-cache-btn"
				onclick={() => void settings.flushCache()}
				aria-label="Flush cached models"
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
			Start Ollama with <code>OLLAMA_ORIGINS="*"</code> so your browser can call localhost.
		</p>
	{:else if settings.activeProviderId === 'byok'}
		<label class="field">
			<span>Provider</span>
			<select
				value={settings.byokVendor}
				onchange={(e) => settings.setByokVendor(e.currentTarget.value as ByokVendor)}
			>
				<option value="gemini">Google Gemini</option>
				<option value="openai">OpenAI</option>
			</select>
		</label>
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

	{#if onRequestClearAllData}
		<div class="storage-section">
			<div class="cache-row">
				<p class="note">
					All canvas data, screenshots (10 MB cap), and settings stay in this browser.
				</p>
				<button
					type="button"
					class="flush-cache-btn"
					onclick={onRequestClearAllData}
					aria-label="Clear all browser data"
				>
					<Icon name="trash-2" size={14} />
					<span>Clear all data</span>
				</button>
			</div>
		</div>
	{/if}
</aside>

<style>
	.settings-panel {
		position: fixed;
		inset-block-start: 6rem;
		inset-inline-start: 50%;
		transform: translateX(-50%);
		z-index: 25;
		inline-size: 21.25rem;
		max-inline-size: calc(100vw - 1.5rem);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-popover);
		padding: var(--space-3-5);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		user-select: text;
	}

	.popover-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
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
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-1);
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}

	.close-btn:hover {
		background: var(--color-accent-subtle);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--color-fg-muted);
	}

	.field input,
	.field select {
		inline-size: 100%;
		box-sizing: border-box;
		font-size: var(--text-sm);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-2-5);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		transition: border-color var(--motion) ease;
	}

	.field input:hover,
	.field select:hover {
		border-color: var(--color-border-strong);
	}

	.cache-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.storage-section {
		padding-block-start: var(--space-3);
		border-block-start: 1px solid var(--color-border-subtle);
	}

	.cache-row .note {
		flex: 1;
	}

	.note {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-fg-muted);
		background: var(--color-bg-muted);
		padding-block: var(--space-2);
		padding-inline: var(--space-2-5);
		border-radius: var(--radius-sm);
	}

	.flush-cache-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-2-5);
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-fg-muted);
		background: var(--color-bg-muted);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
	}

	.flush-cache-btn:hover {
		color: var(--color-danger);
		background: var(--color-danger-subtle);
		border-color: color-mix(in oklch, var(--color-danger) 35%, transparent);
	}

	@media (min-width: 48rem) {
		.settings-panel {
			inset-block-start: 50%;
			inset-inline-start: calc(var(--sidebar-width, var(--sidebar-width-wide)) + var(--space-4));
			transform: translateY(-50%);
		}
	}
</style>
