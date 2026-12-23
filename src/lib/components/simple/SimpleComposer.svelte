<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		disabled?: boolean;
		onPickFile: (file: File) => void;
		onOpenDesktopCamera: () => void;
	}

	let { disabled = false, onPickFile, onOpenDesktopCamera }: Props = $props();

	let cameraInputEl = $state<HTMLInputElement | null>(null);
	let galleryInputEl = $state<HTMLInputElement | null>(null);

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
	</div>
</footer>

<style>
	.composer-bar {
		position: sticky;
		inset-block-end: 0;
		z-index: 20;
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
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--md-sys-space-2);
		flex: 1 1 0;
		min-block-size: 2.875rem;
		padding-inline: var(--md-sys-space-3-5);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface);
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
		background: var(--md-sys-color-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.composer-btn:active:not(:disabled) {
		transform: scale(0.985);
	}

	.composer-btn.primary {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	.composer-btn.primary:hover:not(:disabled) {
		opacity: 0.9;
		background: var(--md-sys-color-primary);
	}

	.composer-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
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
		.composer-actions {
			justify-content: center;
		}

		.composer-btn {
			flex: 0 1 14rem;
		}
	}
</style>
