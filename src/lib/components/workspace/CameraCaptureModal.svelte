<script lang="ts">
	import { announceAssertive, announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		onCapture: (blob: Blob) => void | Promise<void>;
	}

	let { open, onClose, onCapture }: Props = $props();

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

	function handleKeyDown(event: KeyboardEvent) {
		if (open && event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if open}
	<div class="camera-backdrop" role="presentation">
		<div
			class="camera-dialog"
			role="dialog"
			aria-modal="true"
			aria-labelledby="camera-dialog-title"
		>
			<header class="camera-header">
				<h2 id="camera-dialog-title">Capture formula photo</h2>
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
	</div>
{/if}

<style>
	.camera-backdrop {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: grid;
		place-items: center;
		padding: var(--space-4);
		background: color-mix(in oklch, var(--color-bg) 35%, oklch(0% 0 0 / 0.65));
		backdrop-filter: blur(4px);
	}

	.camera-dialog {
		width: min(100%, 34rem);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
		border-radius: var(--radius-xl);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		box-shadow: var(--shadow-lg);
		color: var(--color-fg);
	}

	.camera-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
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
		border-radius: var(--radius-md);
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.icon-btn:hover {
		background: var(--color-surface-hover);
		color: var(--color-fg);
	}

	.icon-btn:focus-visible,
	.primary-btn:focus-visible,
	.secondary-btn:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}

	.camera-stage {
		position: relative;
		aspect-ratio: 4 / 3;
		width: 100%;
		overflow: hidden;
		border-radius: var(--radius-lg);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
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
		gap: var(--space-2);
		padding: var(--space-4);
		text-align: center;
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
	}

	.camera-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
	}

	.primary-btn,
	.secondary-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius-md);
		font-size: var(--text-sm);
		font-weight: 500;
		cursor: pointer;
		border: 1px solid var(--color-border);
	}

	.secondary-btn {
		background: var(--color-surface);
		color: var(--color-fg);
	}

	.secondary-btn:hover {
		background: var(--color-surface-hover);
	}

	.primary-btn {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-fg);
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
