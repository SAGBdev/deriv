<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import type { OcrModelOption } from '#lib/ocr/types.ts';

	interface Props {
		value: string;
		options: readonly OcrModelOption[];
		ariaLabel: string;
		defaultLabel?: string;
		class?: ClassValue;
		onchange: (value: string) => void;
		ondblclick?: (event: MouseEvent) => void;
	}

	let {
		value,
		options,
		ariaLabel,
		defaultLabel,
		class: className,
		onchange,
		ondblclick
	}: Props = $props();

	const onnxOptions = $derived(options.filter((opt) => opt.group === 'onnx'));
	const providerOptions = $derived(options.filter((opt) => opt.group === 'providers'));
</script>

<select
	class={['ocr-model-select', className]}
	aria-label={ariaLabel}
	{value}
	{ondblclick}
	onchange={(e) => onchange(e.currentTarget.value)}
>
	{#if defaultLabel}
		<option value="">{defaultLabel}</option>
	{/if}
	<optgroup label="In-Browser ONNX">
		{#each onnxOptions as opt (opt.value)}
			<option value={opt.value}>{opt.label}</option>
		{/each}
	</optgroup>
	<optgroup label="Providers">
		{#each providerOptions as opt (opt.value)}
			<option value={opt.value}>{opt.label}</option>
		{/each}
	</optgroup>
</select>

<style>
	.ocr-model-select {
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		cursor: pointer;
		text-overflow: ellipsis;
		transition:
			border-color var(--motion) ease,
			background-color var(--motion) ease;
	}

	.ocr-model-select:hover {
		border-color: var(--md-sys-color-outline-strong);
	}

	.ocr-model-select:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
	}
</style>
