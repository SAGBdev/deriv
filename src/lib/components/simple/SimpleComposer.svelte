<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { parseModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';

	interface Props {
		activeModelValue: string;
		modelOptions: readonly OcrModelOption[];
		disabled?: boolean;
		onPickFile: (file: File) => void;
		onOpenDesktopCamera: () => void;
		onSelectModel: (selection: OcrModelSelection) => void;
	}

	let {
		activeModelValue,
		modelOptions,
		disabled = false,
		onPickFile,
		onOpenDesktopCamera,
		onSelectModel
	}: Props = $props();

	let cameraInputEl = $state<HTMLInputElement | null>(null);
	let galleryInputEl = $state<HTMLInputElement | null>(null);

	const onnxOptions = $derived(modelOptions.filter((opt) => opt.group === 'onnx'));
	const providerOptions = $derived(modelOptions.filter((opt) => opt.group === 'providers'));

	function isTouchPreferred(): boolean {
		if (typeof window === 'undefined') return false;
		return window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
	}

	function handleCameraClick() {
		if (isTouchPreferred()) {
			cameraInputEl?.click();
		} else {
			onOpenDesktopCamera();
		}
	}

	function handleFileChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) {
			onPickFile(file);
		}
	}

	function handleModelChange(event: Event) {
		const select = event.currentTarget as HTMLSelectElement;
		const parsed = parseModelSelection(select.value);
		if (parsed) {
			onSelectModel(parsed);
		}
	}
</script>

<footer class="composer-bar" aria-label="Image capture actions">
	<div class="composer-inner">
		<input
			bind:this={cameraInputEl}
			type="file"
			accept="image/*"
			capture="environment"
			class="sr-only"
			tabindex="-1"
			aria-hidden="true"
			onchange={handleFileChange}
		/>
		<input
			bind:this={galleryInputEl}
			type="file"
			accept="image/*"
			class="sr-only"
			tabindex="-1"
			aria-hidden="true"
			onchange={handleFileChange}
		/>

		<div class="composer-actions">
			<button
				type="button"
				class="composer-btn primary"
				onclick={handleCameraClick}
				{disabled}
				aria-label="Take photo with camera"
			>
				<Icon name="camera" size={18} />
				<span>Camera</span>
			</button>

			<button
				type="button"
				class="composer-btn"
				onclick={() => galleryInputEl?.click()}
				{disabled}
				aria-label="Upload image from gallery"
			>
				<Icon name="image-plus" size={18} />
				<span>Upload</span>
			</button>
		</div>

		<label class="model-chip">
			<span class="sr-only">Active OCR model</span>
			<select
				class="model-select"
				aria-label="OCR model"
				value={activeModelValue}
				onchange={handleModelChange}
			>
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
		</label>
	</div>
</footer>

<style>
	.composer-bar {
		position: sticky;
		inset-block-end: 0;
		z-index: 20;
		flex-shrink: 0;
		padding-block-start: var(--space-2-5);
		padding-block-end: max(var(--space-2-5), env(safe-area-inset-bottom));
		padding-inline: var(--space-3);
		background: color-mix(in oklch, var(--color-shell) 94%, transparent);
		backdrop-filter: blur(10px);
		border-block-start: 1px solid var(--color-border-subtle);
	}

	.composer-inner {
		inline-size: min(100%, 46rem);
		margin-inline: auto;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}

	.composer-actions {
		display: flex;
		flex: 1 1 auto;
		align-items: center;
		gap: var(--space-2);
		min-inline-size: 0;
	}

	.composer-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		flex: 1 1 0;
		min-block-size: 2.75rem;
		padding-inline: var(--space-3-5);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			opacity var(--motion) ease,
			transform var(--motion) ease;
	}

	.composer-btn:hover:not(:disabled) {
		background: var(--color-bg);
		border-color: var(--color-border-strong);
	}

	.composer-btn:active:not(:disabled) {
		transform: scale(0.985);
	}

	.composer-btn.primary {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-fg);
	}

	.composer-btn.primary:hover:not(:disabled) {
		opacity: 0.9;
		background: var(--color-accent);
	}

	.composer-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.model-chip {
		display: flex;
		flex: 1 1 100%;
		min-inline-size: 0;
	}

	.model-select {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 2.5rem;
		padding-inline: var(--space-2-5);
		border: 1px solid var(--color-border-control);
		border-radius: var(--radius-md);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
	}

	.model-select:hover {
		border-color: var(--color-border-control-strong);
	}

	.sr-only {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}

	@media (min-width: 36rem) {
		.composer-inner {
			flex-wrap: nowrap;
		}

		.composer-actions {
			flex: 0 0 auto;
		}

		.composer-btn {
			flex: 0 0 auto;
		}

		.model-chip {
			flex: 1 1 auto;
			max-inline-size: 16rem;
			margin-inline-start: auto;
		}
	}
</style>
