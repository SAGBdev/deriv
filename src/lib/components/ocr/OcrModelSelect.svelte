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
	class={['ui-input', 'ocr-model-select', className]}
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
		inline-size: auto;
		font-family: var(--font-sans);
		font-size: var(--text-xs);
		cursor: pointer;
		text-overflow: ellipsis;
	}
</style>
