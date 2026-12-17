<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import { parseModelSelection } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import { MIN_CROP_FRACTION } from '#lib/simple/image.ts';
	import type { NormalizedRect, StagedImage } from '#lib/simple/types.ts';

	interface Props {
		staged: StagedImage | null;
		activeModelValue: string;
		modelOptions: readonly OcrModelOption[];
		isSubmitting?: boolean;
		onCancel: () => void;
		onConfirm: (crop: NormalizedRect | null, modelOverride: OcrModelSelection | null) => void;
	}

	type DragMode = 'draw' | 'move' | 'nw' | 'ne' | 'sw' | 'se';

	let {
		staged,
		activeModelValue,
		modelOptions,
		isSubmitting = false,
		onCancel,
		onConfirm
	}: Props = $props();

	let crop = $derived.by<NormalizedRect | null>(() => {
		void staged;
		return null;
	});
	let selectedModelValue = $derived.by(() => {
		void staged;
		return activeModelValue;
	});
	let surfaceEl = $state<HTMLDivElement | null>(null);

	let dragState: {
		mode: DragMode;
		pointerId: number;
		startX: number;
		startY: number;
		originRect: NormalizedRect;
	} | null = null;

	const onnxOptions = $derived(modelOptions.filter((opt) => opt.group === 'onnx'));
	const providerOptions = $derived(modelOptions.filter((opt) => opt.group === 'providers'));

	function clamp01(v: number): number {
		return Math.min(1, Math.max(0, v));
	}

	function getNormalizedPoint(e: PointerEvent): { x: number; y: number } | null {
		if (!surfaceEl) return null;
		const rect = surfaceEl.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		return {
			x: clamp01((e.clientX - rect.left) / rect.width),
			y: clamp01((e.clientY - rect.top) / rect.height)
		};
	}

	function handleSurfacePointerDown(e: PointerEvent) {
		const pt = getNormalizedPoint(e);
		if (
			pt &&
			crop &&
			pt.x >= crop.x &&
			pt.x <= crop.x + crop.width &&
			pt.y >= crop.y &&
			pt.y <= crop.y + crop.height
		) {
			startInteraction('move', e);
			return;
		}
		startInteraction('draw', e);
	}

	function startInteraction(mode: DragMode, e: PointerEvent) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		const pt = getNormalizedPoint(e);
		if (!pt || !surfaceEl) return;

		e.preventDefault();
		e.stopPropagation();
		try {
			surfaceEl.setPointerCapture(e.pointerId);
		} catch {
			// Ignore capture errors in synthetic pointer tests
		}

		const originRect: NormalizedRect =
			mode === 'draw'
				? { x: pt.x, y: pt.y, width: 0, height: 0 }
				: (crop ?? { x: pt.x, y: pt.y, width: 0, height: 0 });

		dragState = {
			mode,
			pointerId: e.pointerId,
			startX: pt.x,
			startY: pt.y,
			originRect: { ...originRect }
		};

		if (mode === 'draw') {
			crop = { x: pt.x, y: pt.y, width: 0, height: 0 };
		}
	}

	function handlePointerMove(e: PointerEvent) {
		if (!dragState || dragState.pointerId !== e.pointerId) return;
		const pt = getNormalizedPoint(e);
		if (!pt) return;

		const { mode, startX, startY, originRect } = dragState;

		if (mode === 'draw') {
			const left = Math.min(startX, pt.x);
			const top = Math.min(startY, pt.y);
			crop = {
				x: left,
				y: top,
				width: Math.abs(pt.x - startX),
				height: Math.abs(pt.y - startY)
			};
			return;
		}

		if (mode === 'move') {
			const dx = pt.x - startX;
			const dy = pt.y - startY;
			const nextX = Math.min(1 - originRect.width, Math.max(0, originRect.x + dx));
			const nextY = Math.min(1 - originRect.height, Math.max(0, originRect.y + dy));
			crop = {
				x: nextX,
				y: nextY,
				width: originRect.width,
				height: originRect.height
			};
			return;
		}

		const rightEdge = originRect.x + originRect.width;
		const bottomEdge = originRect.y + originRect.height;

		let x1 = originRect.x;
		let y1 = originRect.y;
		let x2 = rightEdge;
		let y2 = bottomEdge;

		if (mode === 'nw' || mode === 'sw') {
			x1 = Math.min(pt.x, x2 - MIN_CROP_FRACTION);
		} else {
			x2 = Math.max(pt.x, x1 + MIN_CROP_FRACTION);
		}

		if (mode === 'nw' || mode === 'ne') {
			y1 = Math.min(pt.y, y2 - MIN_CROP_FRACTION);
		} else {
			y2 = Math.max(pt.y, y1 + MIN_CROP_FRACTION);
		}

		crop = {
			x: clamp01(x1),
			y: clamp01(y1),
			width: Math.max(MIN_CROP_FRACTION, clamp01(x2) - clamp01(x1)),
			height: Math.max(MIN_CROP_FRACTION, clamp01(y2) - clamp01(y1))
		};
	}

	function handlePointerEnd(e: PointerEvent) {
		if (!dragState || dragState.pointerId !== e.pointerId) return;
		if (surfaceEl?.hasPointerCapture?.(e.pointerId)) {
			try {
				surfaceEl.releasePointerCapture(e.pointerId);
			} catch {
				// Ignore
			}
		}
		if (crop && (crop.width < MIN_CROP_FRACTION || crop.height < MIN_CROP_FRACTION)) {
			crop = null;
		}
		dragState = null;
	}

	function handleConfirm() {
		if (!staged || isSubmitting) return;
		const parsed = parseModelSelection(selectedModelValue);
		onConfirm(crop, parsed);
	}

	const hasSelection = $derived(
		crop !== null && crop.width >= MIN_CROP_FRACTION && crop.height >= MIN_CROP_FRACTION
	);
	const primaryLabel = $derived(
		isSubmitting ? 'Preparing…' : hasSelection ? 'Recognize selection' : 'Recognize full image'
	);
</script>

<ModalDialog open={staged !== null} onClose={onCancel} class="crop-dialog">
	{#snippet children({ titleId })}
		{#if staged}
			<div class="crop-modal-body">
				<header class="crop-header">
					<div class="crop-title-group">
						<h2 id={titleId}>Preview &amp; crop</h2>
						<span class="dim-badge">{staged.width}×{staged.height}</span>
					</div>
					<button
						type="button"
						class="close-btn"
						onclick={onCancel}
						aria-label="Close preview"
						title="Cancel (Esc)"
					>
						<Icon name="x" size={16} />
					</button>
				</header>

				<div class="crop-stage">
					<div
						bind:this={surfaceEl}
						class="crop-surface"
						role="application"
						aria-label="Image crop area. Drag to select a region."
						onpointerdown={handleSurfacePointerDown}
						onpointermove={handlePointerMove}
						onpointerup={handlePointerEnd}
						onpointercancel={handlePointerEnd}
					>
						<img
							class="crop-image"
							src={staged.objectUrl}
							alt="Math formula preview"
							width={staged.width}
							height={staged.height}
							draggable="false"
						/>

						{#if crop}
							<div
								class="crop-box"
								style:inset-inline-start="{crop.x * 100}%"
								style:inset-block-start="{crop.y * 100}%"
								style:inline-size="{crop.width * 100}%"
								style:block-size="{crop.height * 100}%"
							>
								<button
									type="button"
									class="crop-handle nw"
									aria-label="Resize top-left corner"
									onpointerdown={(e) => startInteraction('nw', e)}
								></button>
								<button
									type="button"
									class="crop-handle ne"
									aria-label="Resize top-right corner"
									onpointerdown={(e) => startInteraction('ne', e)}
								></button>
								<button
									type="button"
									class="crop-handle sw"
									aria-label="Resize bottom-left corner"
									onpointerdown={(e) => startInteraction('sw', e)}
								></button>
								<button
									type="button"
									class="crop-handle se"
									aria-label="Resize bottom-right corner"
									onpointerdown={(e) => startInteraction('se', e)}
								></button>
							</div>
						{/if}
					</div>
				</div>

				<div class="crop-status-row">
					{#if hasSelection}
						<span class="crop-hint">
							<Icon name="crop" size={14} />
							<span>Area selected</span>
						</span>
						<button type="button" class="reset-btn" onclick={() => (crop = null)}>
							<Icon name="rotate-ccw" size={13} />
							<span>Full image</span>
						</button>
					{:else}
						<span class="crop-hint">Drag on image to select an area, or send full image.</span>
					{/if}
				</div>

				<footer class="crop-footer">
					<select
						class="crop-model-select"
						aria-label="Model for this image"
						bind:value={selectedModelValue}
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

					<div class="crop-cta-group">
						<button type="button" class="secondary-btn" onclick={onCancel} disabled={isSubmitting}>
							Cancel
						</button>
						<button
							type="button"
							class="primary-btn"
							onclick={handleConfirm}
							disabled={isSubmitting}
						>
							<Icon name="send" size={15} />
							<span>{primaryLabel}</span>
						</button>
					</div>
				</footer>
			</div>
		{/if}
	{/snippet}
</ModalDialog>

<style>
	:global(dialog.crop-dialog) {
		inline-size: min(100vw, 38rem);
		max-inline-size: 100vw;
		max-block-size: 94dvh;
		margin-block-end: 0;
		border-end-start-radius: 0;
		border-end-end-radius: 0;
		border-start-start-radius: var(--radius-sheet);
		border-start-end-radius: var(--radius-sheet);
		overflow: hidden;
	}

	@media (min-width: 40rem) {
		:global(dialog.crop-dialog) {
			inline-size: min(92vw, 38rem);
			margin: auto;
			border-radius: var(--radius-lg);
		}
	}

	.crop-modal-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-3-5);
		padding-block-end: max(var(--space-3-5), env(safe-area-inset-bottom));
		max-block-size: 94dvh;
		box-sizing: border-box;
	}

	.crop-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.crop-title-group {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.crop-header h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: var(--leading-tight);
	}

	.dim-badge {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
		padding-block: var(--space-0-5);
		padding-inline: var(--space-1-5);
		border-radius: var(--radius-xs);
		background: var(--color-bg-muted);
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 2rem;
		block-size: 2rem;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.close-btn:hover {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.crop-stage {
		display: grid;
		place-items: center;
		padding: var(--space-2);
		border-radius: var(--radius-md);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		overflow: hidden;
		min-block-size: 10rem;
	}

	.crop-surface {
		position: relative;
		display: inline-block;
		line-height: 0;
		max-inline-size: 100%;
		overflow: hidden;
		border-radius: var(--radius-xs);
		touch-action: none;
		user-select: none;
		cursor: crosshair;
	}

	.crop-image {
		display: block;
		max-inline-size: 100%;
		max-block-size: 52dvh;
		inline-size: auto;
		block-size: auto;
		pointer-events: none;
	}

	.crop-box {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid var(--color-info);
		box-shadow: 0 0 0 9999px oklch(0.15 0.004 75 / 0.56);
		cursor: move;
	}

	/* 44x44px touch-friendly corner resize handles */
	.crop-handle {
		position: absolute;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		padding: 0;
		border: 0;
		background: transparent;
		display: grid;
		place-items: center;
		touch-action: none;
	}

	.crop-handle::after {
		content: '';
		inline-size: 0.75rem;
		block-size: 0.75rem;
		border-radius: var(--radius-pill);
		background: var(--color-bg-subtle);
		border: 2px solid var(--color-info);
		box-shadow: var(--shadow-popover);
	}

	.crop-handle.nw {
		inset-inline-start: 0;
		inset-block-start: 0;
		transform: translate(-50%, -50%);
		cursor: nwse-resize;
	}

	.crop-handle.ne {
		inset-inline-end: 0;
		inset-block-start: 0;
		transform: translate(50%, -50%);
		cursor: nesw-resize;
	}

	.crop-handle.sw {
		inset-inline-start: 0;
		inset-block-end: 0;
		transform: translate(-50%, 50%);
		cursor: nesw-resize;
	}

	.crop-handle.se {
		inset-inline-end: 0;
		inset-block-end: 0;
		transform: translate(50%, 50%);
		cursor: nwse-resize;
	}

	.crop-status-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-block-size: 1.75rem;
	}

	.crop-hint {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.reset-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
	}

	.reset-btn:hover {
		background: var(--color-bg-muted);
	}

	.crop-footer {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.crop-model-select {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 2.375rem;
		padding-inline: var(--space-2-5);
		border: 1px solid var(--color-border-control);
		border-radius: var(--radius-md);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: var(--text-xs);
	}

	.crop-cta-group {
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
		min-block-size: 2.625rem;
		padding-inline: var(--space-3-5);
		border-radius: var(--radius-md);
		font-size: var(--text-sm);
		font-weight: 500;
		cursor: pointer;
		border: 1px solid var(--color-border);
	}

	.secondary-btn {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.secondary-btn:hover:not(:disabled) {
		background: var(--color-bg);
	}

	.primary-btn {
		flex: 1 1 auto;
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-fg);
	}

	.primary-btn:hover:not(:disabled) {
		opacity: 0.9;
	}

	.primary-btn:disabled,
	.secondary-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	@media (min-width: 36rem) {
		.crop-footer {
			flex-direction: row;
			align-items: center;
			justify-content: space-between;
		}

		.crop-model-select {
			max-inline-size: 13.5rem;
		}

		.primary-btn {
			flex: 0 0 auto;
		}
	}
</style>
