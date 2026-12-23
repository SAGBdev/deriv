<script lang="ts">
	import { announceAssertive, announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		onCapture: (blob: Blob) => void | Promise<void>;
		onCaptureCanvas?: (canvas: HTMLCanvasElement) => void | Promise<void>;
	}

	let { open, onClose, onCapture, onCaptureCanvas }: Props = $props();

	let videoEl = $state<HTMLVideoElement | null>(null);
	let fileInputEl = $state<HTMLInputElement | null>(null);
	let stream = $state<MediaStream | null>(null);
	let errorMessage = $state<string | null>(null);
	let isStarting = $state(false);
	let isCapturing = $state(false);

	function stopStream() {
		if (!stream) return;
		for (const track of stream.getTracks()) {
			track.stop();
		}
		stream = null;
	}

	$effect(() => {
		if (!open) {
			stopStream();
			errorMessage = null;
			isStarting = false;
			isCapturing = false;
			return;
		}

		let cancelled = false;
		errorMessage = null;

		if (
			typeof navigator === 'undefined' ||
			!navigator.mediaDevices ||
			typeof navigator.mediaDevices.getUserMedia !== 'function'
		) {
			errorMessage = 'Camera preview is unavailable in this browser. Use Native Camera instead.';
			return;
		}

		isStarting = true;
		void navigator.mediaDevices
			.getUserMedia({
				video: { facingMode: { ideal: 'environment' } },
				audio: false
			})
			.then((mediaStream) => {
				if (cancelled) {
					for (const track of mediaStream.getTracks()) track.stop();
					return;
				}
				stream = mediaStream;
				if (videoEl) {
					videoEl.srcObject = mediaStream;
				}
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				errorMessage =
					err instanceof Error
						? err.message
						: 'Could not access camera. Check permissions or use Native Camera.';
			})
			.finally(() => {
				if (!cancelled) isStarting = false;
			});

		return () => {
			cancelled = true;
			stopStream();
		};
	});

	$effect(() => {
		if (videoEl && stream) {
			videoEl.srcObject = stream;
		}
	});

	let wasStarting = false;
	$effect(() => {
		if (isStarting && !wasStarting) {
			announcePolite('Starting camera…');
		}
		wasStarting = isStarting;
	});

	let lastAnnouncedError: string | null = null;
	$effect(() => {
		if (errorMessage && errorMessage !== lastAnnouncedError) {
			announceAssertive(errorMessage);
		}
		lastAnnouncedError = errorMessage;
	});

	async function handleTakePhoto() {
		if (!videoEl || !stream || isCapturing) return;
		const width = videoEl.videoWidth;
		const height = videoEl.videoHeight;
		if (!width || !height) return;

		isCapturing = true;
		try {
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			ctx.drawImage(videoEl, 0, 0, width, height);
			if (onCaptureCanvas) {
				await onCaptureCanvas(canvas);
				onClose();
				return;
			}
			const blob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob((result) => resolve(result), 'image/png')
			);
			if (blob) {
				await onCapture(blob);
				onClose();
			}
		} finally {
			isCapturing = false;
		}
	}

	async function handleNativeCameraChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		await onCapture(file);
		onClose();
	}
</script>

<ModalDialog {open} {onClose} class="camera-dialog">
	{#snippet children({ titleId })}
		<div class="camera-dialog-body">
			<header class="camera-header">
				<h2 id={titleId}>Capture formula photo</h2>
				<button
					type="button"
					class="icon-btn"
					onclick={onClose}
					aria-label="Close camera"
					title="Close (Esc)"
				>
					<Icon name="x" />
				</button>
			</header>

			<div class="camera-stage">
				{#if errorMessage}
					<div class="camera-fallback">
						<Icon name="camera" size={28} />
						<p role="alert" aria-live="off">{errorMessage}</p>
					</div>
				{:else}
					<video
						bind:this={videoEl}
						class="camera-video"
						aria-label="Live camera preview"
						autoplay
						playsinline
						muted
					></video>
					{#if isStarting}
						<div class="camera-status">Starting camera…</div>
					{/if}
				{/if}
			</div>

			<footer class="camera-actions">
				<input
					bind:this={fileInputEl}
					type="file"
					accept="image/*"
					capture="environment"
					class="sr-only"
					tabindex="-1"
					aria-hidden="true"
					onchange={handleNativeCameraChange}
				/>
				<button type="button" class="secondary-btn" onclick={() => fileInputEl?.click()}>
					Native Camera
				</button>
				<button
					type="button"
					class="primary-btn"
					onclick={handleTakePhoto}
					disabled={!stream || isStarting || isCapturing}
				>
					<Icon name="camera" />
					<span>{isCapturing ? 'Capturing…' : 'Take Photo'}</span>
				</button>
			</footer>
		</div>
	{/snippet}
</ModalDialog>

<style>
	:global(dialog.camera-dialog) {
		width: min(100%, 34rem);
		border-radius: var(--md-sys-shape-corner-medium);
		background: var(--md-sys-color-surface-container);
		border: 1px solid var(--md-sys-color-outline-variant);
		box-shadow: var(--md-sys-elevation-level2);
		color: var(--md-sys-color-on-surface);
	}

	.camera-dialog-body {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-4);
		padding: var(--md-sys-space-5);
	}

	.camera-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
	}

	.camera-header h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
	}

	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2rem;
		height: 2rem;
		border-radius: var(--md-sys-shape-corner-small);
		border: 1px solid transparent;
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		cursor: pointer;
	}

	.icon-btn:hover {
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
	}

	.icon-btn:focus-visible,
	.primary-btn:focus-visible,
	.secondary-btn:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 2px;
	}

	.camera-stage {
		position: relative;
		aspect-ratio: 4 / 3;
		width: 100%;
		overflow: hidden;
		border-radius: var(--md-sys-shape-corner-medium);
		background: var(--md-sys-color-surface);
		border: 1px solid var(--md-sys-color-outline-variant);
		display: grid;
		place-items: center;
	}

	.camera-video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.camera-status,
	.camera-fallback {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--md-sys-space-2);
		padding: var(--md-sys-space-4);
		text-align: center;
		color: var(--md-sys-color-on-surface-variant);
		font-size: var(--text-sm);
	}

	.camera-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--md-sys-space-2);
	}

	.primary-btn,
	.secondary-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-4);
		border-radius: var(--md-sys-shape-corner-full);
		font-size: var(--text-sm);
		font-weight: 500;
		cursor: pointer;
		border: 1px solid var(--md-sys-color-outline-variant);
	}

	.secondary-btn {
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
	}

	.secondary-btn:hover {
		background: var(--md-sys-color-surface);
	}

	.primary-btn {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	.primary-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>
