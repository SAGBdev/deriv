<script lang="ts">
	import { useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		disabled?: boolean;
		onPickFile: (file: File) => void;
		onOpenDesktopCamera: () => void;
	}

	let { disabled = false, onPickFile, onOpenDesktopCamera }: Props = $props();

	const focusRegistry = useFocusRegistry();

	let cameraInputEl = $state<HTMLInputElement | null>(null);
	let galleryInputEl = $state<HTMLInputElement | null>(null);

	function isTouchPreferred(): boolean {
		if (typeof window === 'undefined') return false;
		return window.matchMedia('(pointer: coarse)').matches;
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
				class="ui-btn ui-btn-primary composer-btn"
				{@attach focusRegistry?.attach('simple-composer-btn')}
				onclick={handleCameraClick}
				{disabled}
				aria-label="Take photo with camera"
			>
				<Icon name="camera" size={18} />
				<span>Camera</span>
			</button>

			<button
				type="button"
				class="ui-btn composer-btn"
				{@attach focusRegistry?.attach('simple-composer-btn')}
				onclick={() => galleryInputEl?.click()}
				{disabled}
				aria-label="Upload image from gallery"
			>
				<Icon name="image-plus" size={18} />
				<span>Upload</span>
			</button>
		</div>
	</div>
</footer>

<style>
	.composer-bar {
		position: sticky;
		inset-block-end: 0;
		z-index: var(--z-chrome);
		flex-shrink: 0;
		padding-block-start: var(--md-sys-space-3);
		padding-block-end: max(var(--md-sys-space-2-5), env(safe-area-inset-bottom));
		padding-inline: var(--md-sys-space-4);
		background: color-mix(in oklch, var(--md-sys-color-surface-dim) 94%, transparent);
		backdrop-filter: blur(10px);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
	}

	.composer-inner {
		inline-size: min(100%, 46rem);
		margin-inline: auto;
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-2);
	}

	.composer-actions {
		display: flex;
		flex: 1 1 auto;
		align-items: center;
		gap: var(--md-sys-space-2);
		min-inline-size: 0;
	}

	.composer-btn {
		flex: 1 1 0;
		min-block-size: 2.875rem;
		padding-inline: var(--md-sys-space-3-5);
	}

	.composer-btn:not(.ui-btn-primary) {
		background: var(--md-sys-color-surface-container);
	}

	.composer-btn:hover:not(:disabled, .ui-btn-primary) {
		background: var(--md-sys-color-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.composer-btn:disabled {
		opacity: 0.5;
	}

	@media (min-width: 36rem) {
		.composer-actions {
			justify-content: center;
		}

		.composer-btn {
			flex: 0 1 14rem;
		}
	}
</style>
