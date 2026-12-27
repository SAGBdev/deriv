<script lang="ts">
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';

	interface Props {
		settings: OcrSettingsStore;
	}

	let { settings }: Props = $props();
</script>

<div class="ui-field field">
	<span id="byok-vendor-label">Provider</span>
	<div class="ui-segmented segmented-grid" role="radiogroup" aria-labelledby="byok-vendor-label">
		{#each settings.byokVendors as vendor, index (vendor.id)}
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
						count: settings.byokVendors.length,
						orientation: 'horizontal',
						onSelect: (next) => {
							settings.setByokVendor(settings.byokVendors[next].id);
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
		placeholder={settings.byokApiKeyPlaceholder}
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

<style>
	.field {
		font-size: var(--text-sm);
		font-weight: 500;
	}

	.field input {
		background: var(--md-sys-color-surface-container);
	}

	.segmented-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
</style>
