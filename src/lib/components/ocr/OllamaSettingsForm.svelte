<script lang="ts">
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';

	interface Props {
		settings: OcrSettingsStore;
	}

	let { settings }: Props = $props();
</script>

<label class="ui-field field">
	<span>Ollama Base URL</span>
	<input
		class="ui-input"
		type="url"
		value={settings.ollamaUrl}
		oninput={(e) => settings.setOllamaUrl(e.currentTarget.value)}
		placeholder={settings.ollamaDefaults.url}
	/>
</label>
<label class="ui-field field">
	<span>Model Name</span>
	<input
		class="ui-input"
		type="text"
		value={settings.ollamaModel}
		oninput={(e) => settings.setOllamaModel(e.currentTarget.value)}
		placeholder={settings.ollamaDefaults.model}
	/>
</label>
<p class="ui-note">
	Start Ollama with <code>OLLAMA_ORIGINS="{settings.ollamaOriginExample}"</code> so your browser can call
	localhost.
</p>

<style>
	.field {
		font-size: var(--text-sm);
		font-weight: 500;
	}

	.field input {
		background: var(--md-sys-color-surface-container);
	}
</style>
