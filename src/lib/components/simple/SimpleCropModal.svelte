<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { restoreFocusAfterTick, type FocusCandidate } from '#lib/a11y/focus.ts';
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
		fallbackFocus?: FocusCandidate | readonly FocusCandidate[];
		onCancel: () => void;
		onConfirm: (crop: NormalizedRect | null, modelOverride: OcrModelSelection | null) => void;
		onImageLoad?: (width: number, height: number) => void;
		onImageError?: () => void;
	}

	type CornerMode = 'nw' | 'ne' | 'sw' | 'se';
	type DragMode = 'draw' | 'move' | CornerMode;

	const KEYBOARD_STEP_SMALL = 0.01;
	const KEYBOARD_STEP_LARGE = 0.05;
	const DEFAULT_CROP_RECT: NormalizedRect = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };

	let {
		staged,
		activeModelValue,
		modelOptions,
		isSubmitting = false,
		fallbackFocus,
		onCancel,
		onConfirm,
		onImageLoad,
		onImageError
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
	let cropBoxEl = $state<HTMLDivElement | null>(null);
	let selectRegionBtnEl = $state<HTMLButtonElement | null>(null);

	let cachedSurfaceRect: DOMRect | null = null;
	let pendingPointerClient: { x: number; y: number } | null = null;
	let dragRafId: number | null = null;

	let dragState: {
		mode: DragMode;
		pointerId: number;
		startX: number;
		startY: number;
		originRect: NormalizedRect;
		surfaceRect: DOMRect;
	} | null = null;

	const onnxOptions = $derived(modelOptions.filter((opt) => opt.group === 'onnx'));
	const providerOptions = $derived(modelOptions.filter((opt) => opt.group === 'providers'));

	function clamp01(v: number): number {
		return Math.min(1, Math.max(0, v));
	}

	function refreshSurfaceRect(): DOMRect | null {
		if (!surfaceEl) {
			cachedSurfaceRect = null;
			return null;
		}
		const rect = surfaceEl.getBoundingClientRect();
		cachedSurfaceRect = rect.width > 0 && rect.height > 0 ? rect : null;
		return cachedSurfaceRect;
	}

	function cancelPendingDragFrame() {
		if (dragRafId !== null) {
			cancelAnimationFrame(dragRafId);
			dragRafId = null;
		}
	}

	function attachCropSurface(el: HTMLDivElement) {
		surfaceEl = el;
		refreshSurfaceRect();

		el.addEventListener('pointerdown', handleSurfacePointerDown);
		el.addEventListener('pointermove', handlePointerMove);
		el.addEventListener('pointerup', handlePointerEnd);
		el.addEventListener('pointercancel', handlePointerEnd);

		const observer =
			typeof ResizeObserver !== 'undefined'
				? new ResizeObserver(() => {
						refreshSurfaceRect();
					})
				: null;
		observer?.observe(el);

		return () => {
			el.removeEventListener('pointerdown', handleSurfacePointerDown);
			el.removeEventListener('pointermove', handlePointerMove);
			el.removeEventListener('pointerup', handlePointerEnd);
			el.removeEventListener('pointercancel', handlePointerEnd);
			observer?.disconnect();
			cancelPendingDragFrame();
			if (surfaceEl === el) {
				surfaceEl = null;
			}
			cachedSurfaceRect = null;
		};
	}

	function getNormalizedPointFromClient(
		clientX: number,
		clientY: number,
		rect: DOMRect | null
	): { x: number; y: number } | null {
		if (!rect || rect.width <= 0 || rect.height <= 0) return null;
		return {
			x: clamp01((clientX - rect.left) / rect.width),
			y: clamp01((clientY - rect.top) / rect.height)
		};
	}

	function applyDragPoint(pt: { x: number; y: number }) {
		if (!dragState) return;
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

		const clampedX1 = clamp01(x1);
		const clampedY1 = clamp01(y1);
		crop = {
			x: clampedX1,
			y: clampedY1,
			width: Math.max(MIN_CROP_FRACTION, clamp01(x2) - clampedX1),
			height: Math.max(MIN_CROP_FRACTION, clamp01(y2) - clampedY1)
		};
	}

	function flushPendingDragMove() {
		if (!dragState || !pendingPointerClient) return;
		const { x, y } = pendingPointerClient;
		pendingPointerClient = null;
		const rect = cachedSurfaceRect ?? dragState.surfaceRect;
		const pt = getNormalizedPointFromClient(x, y, rect);
		if (!pt) return;
		applyDragPoint(pt);
	}

	function handleSurfacePointerDown(e: PointerEvent) {
		const rect = refreshSurfaceRect();
		const pt = getNormalizedPointFromClient(e.clientX, e.clientY, rect);
		if (
			pt &&
			crop &&
			pt.x >= crop.x &&
			pt.x <= crop.x + crop.width &&
			pt.y >= crop.y &&
			pt.y <= crop.y + crop.height
		) {
			startInteraction('move', e, rect, pt);
			return;
		}
		startInteraction('draw', e, rect, pt);
	}

	function startInteraction(
		mode: DragMode,
		e: PointerEvent,
		precomputedRect?: DOMRect | null,
		precomputedPt?: { x: number; y: number } | null
	) {
		if (e.button !== 0 && e.pointerType === 'mouse') return;
		const rect = precomputedRect !== undefined ? precomputedRect : refreshSurfaceRect();
		const pt =
			precomputedPt !== undefined
				? precomputedPt
				: getNormalizedPointFromClient(e.clientX, e.clientY, rect);
		if (!rect || !pt || !surfaceEl) return;

		e.preventDefault();
		e.stopPropagation();
		try {
			surfaceEl.setPointerCapture(e.pointerId);
		} catch {
			// Ignore capture errors in synthetic pointer tests
		}

		cancelPendingDragFrame();
		pendingPointerClient = null;

		const originRect: NormalizedRect =
			mode === 'draw'
				? { x: pt.x, y: pt.y, width: 0, height: 0 }
				: (crop ?? { x: pt.x, y: pt.y, width: 0, height: 0 });

		dragState = {
			mode,
			pointerId: e.pointerId,
			startX: pt.x,
			startY: pt.y,
			originRect: { ...originRect },
			surfaceRect: rect
		};

		if (mode === 'draw') {
			crop = { x: pt.x, y: pt.y, width: 0, height: 0 };
		}
	}

	function handlePointerMove(e: PointerEvent) {
		if (!dragState || dragState.pointerId !== e.pointerId) return;
		pendingPointerClient = { x: e.clientX, y: e.clientY };
		if (dragRafId === null) {
			dragRafId = requestAnimationFrame(() => {
				dragRafId = null;
				flushPendingDragMove();
			});
		}
	}

	function handlePointerEnd(e: PointerEvent) {
		if (!dragState || dragState.pointerId !== e.pointerId) return;
		cancelPendingDragFrame();
		flushPendingDragMove();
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
		pendingPointerClient = null;
	}

	function announceCropBounds(rect: NormalizedRect) {
		const left = Math.round(rect.x * 100);
		const top = Math.round(rect.y * 100);
		const width = Math.round(rect.width * 100);
		const height = Math.round(rect.height * 100);
		announcePolite(
			`Crop selection: left ${left}%, top ${top}%, width ${width}%, height ${height}%`
		);
	}

	function selectCenterCrop(focusBox: boolean) {
		crop = { ...DEFAULT_CROP_RECT };
		announceCropBounds(crop);
		if (focusBox) {
			void restoreFocusAfterTick([() => cropBoxEl]);
		}
	}

	function clearCrop(focusSelectButton: boolean) {
		crop = null;
		announcePolite('Crop cleared. Full image selected.');
		if (focusSelectButton) {
			void restoreFocusAfterTick([() => selectRegionBtnEl]);
		}
	}

	function handleCropBoxKeyDown(e: KeyboardEvent) {
		if (e.target !== e.currentTarget || !crop) return;

		if (e.key === 'Backspace' || e.key === 'Delete') {
			e.preventDefault();
			clearCrop(true);
			return;
		}

		const step = e.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP_SMALL;
		let dx = 0;
		let dy = 0;
		if (e.key === 'ArrowLeft') dx = -step;
		else if (e.key === 'ArrowRight') dx = step;
		else if (e.key === 'ArrowUp') dy = -step;
		else if (e.key === 'ArrowDown') dy = step;
		else return;

		e.preventDefault();
		const nextX = Math.min(1 - crop.width, Math.max(0, crop.x + dx));
		const nextY = Math.min(1 - crop.height, Math.max(0, crop.y + dy));
		crop = {
			x: nextX,
			y: nextY,
			width: crop.width,
			height: crop.height
		};
		announceCropBounds(crop);
	}

	function handleCornerKeyDown(corner: CornerMode, e: KeyboardEvent) {
		if (!crop) return;

		const step = e.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP_SMALL;
		let dx = 0;
		let dy = 0;
		if (e.key === 'ArrowLeft') dx = -step;
		else if (e.key === 'ArrowRight') dx = step;
		else if (e.key === 'ArrowUp') dy = -step;
		else if (e.key === 'ArrowDown') dy = step;
		else return;

		e.preventDefault();
		e.stopPropagation();

		let x1 = crop.x;
		let y1 = crop.y;
		let x2 = crop.x + crop.width;
		let y2 = crop.y + crop.height;

		if (corner === 'nw' || corner === 'sw') {
			x1 = clamp01(Math.min(x1 + dx, x2 - MIN_CROP_FRACTION));
		} else {
			x2 = clamp01(Math.max(x2 + dx, x1 + MIN_CROP_FRACTION));
		}

		if (corner === 'nw' || corner === 'ne') {
			y1 = clamp01(Math.min(y1 + dy, y2 - MIN_CROP_FRACTION));
		} else {
			y2 = clamp01(Math.max(y2 + dy, y1 + MIN_CROP_FRACTION));
		}

		crop = {
			x: x1,
			y: y1,
			width: Math.max(MIN_CROP_FRACTION, x2 - x1),
			height: Math.max(MIN_CROP_FRACTION, y2 - y1)
		};
		announceCropBounds(crop);
	}

	function handleEdgePercentInput(field: 'x' | 'y' | 'width' | 'height', e: Event) {
		if (!crop) return;
		const input = e.currentTarget as HTMLInputElement;
		const parsed = Number(input.value);
		if (!Number.isFinite(parsed)) return;
		const fraction = clamp01(parsed / 100);

		let { x, y, width, height } = crop;
		if (field === 'x') {
			x = Math.min(1 - MIN_CROP_FRACTION, fraction);
			width = Math.max(MIN_CROP_FRACTION, Math.min(width, 1 - x));
		} else if (field === 'y') {
			y = Math.min(1 - MIN_CROP_FRACTION, fraction);
			height = Math.max(MIN_CROP_FRACTION, Math.min(height, 1 - y));
		} else if (field === 'width') {
			width = Math.max(MIN_CROP_FRACTION, Math.min(1 - x, fraction));
		} else {
			height = Math.max(MIN_CROP_FRACTION, Math.min(1 - y, fraction));
		}

		crop = { x, y, width, height };
		announceCropBounds(crop);
	}

	function handleImageLoad(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		if (img.naturalWidth > 0 && img.naturalHeight > 0) {
			onImageLoad?.(img.naturalWidth, img.naturalHeight);
		}
		refreshSurfaceRect();
	}

	function handleImageError() {
		onImageError?.();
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
	const scrimPath = $derived.by(() => {
		if (!crop) return '';
		const x1 = crop.x * 100;
		const y1 = crop.y * 100;
		const x2 = (crop.x + crop.width) * 100;
		const y2 = (crop.y + crop.height) * 100;
		return `M0 0 H100 V100 H0 Z M${x1} ${y1} H${x2} V${y2} H${x1} Z`;
	});
	const cropLeftPct = $derived(crop ? Math.round(crop.x * 100) : 0);
	const cropTopPct = $derived(crop ? Math.round(crop.y * 100) : 0);
	const cropWidthPct = $derived(crop ? Math.round(crop.width * 100) : 0);
	const cropHeightPct = $derived(crop ? Math.round(crop.height * 100) : 0);
</script>

<ModalDialog open={staged !== null} onClose={onCancel} {fallbackFocus} class="crop-dialog">
	{#snippet children({ titleId })}
		{#if staged}
			<div class="crop-modal-body">
				<header class="crop-header">
					<div class="crop-title-group">
						<h2 id={titleId}>Preview &amp; crop</h2>
						{#if staged.width > 0 && staged.height > 0}
							<span class="dim-badge">{staged.width}×{staged.height}</span>
						{/if}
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
						class="crop-surface"
						role="group"
						aria-label="Image crop preview"
						{@attach attachCropSurface}
					>
						<img
							class="crop-image"
							src={staged.objectUrl}
							alt="Math formula preview"
							width={staged.width > 0 ? staged.width : undefined}
							height={staged.height > 0 ? staged.height : undefined}
							draggable="false"
							onload={handleImageLoad}
							onerror={handleImageError}
						/>

						{#if crop}
							<svg
								class="crop-scrim"
								viewBox="0 0 100 100"
								preserveAspectRatio="none"
								aria-hidden="true"
							>
								<path fill-rule="evenodd" d={scrimPath} />
							</svg>

							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
							<div
								bind:this={cropBoxEl}
								class="crop-box"
								role="group"
								tabindex="0"
								aria-label="Crop selection. Use arrow keys to move, Shift plus arrow keys for larger steps, or Tab to resize handles."
								style:inset-inline-start="{crop.x * 100}%"
								style:inset-block-start="{crop.y * 100}%"
								style:inline-size="{crop.width * 100}%"
								style:block-size="{crop.height * 100}%"
								onkeydown={handleCropBoxKeyDown}
							>
								<button
									type="button"
									class="crop-handle nw"
									aria-label="Resize top-left corner"
									onpointerdown={(e) => startInteraction('nw', e)}
									onkeydown={(e) => handleCornerKeyDown('nw', e)}
								></button>
								<button
									type="button"
									class="crop-handle ne"
									aria-label="Resize top-right corner"
									onpointerdown={(e) => startInteraction('ne', e)}
									onkeydown={(e) => handleCornerKeyDown('ne', e)}
								></button>
								<button
									type="button"
									class="crop-handle sw"
									aria-label="Resize bottom-left corner"
									onpointerdown={(e) => startInteraction('sw', e)}
									onkeydown={(e) => handleCornerKeyDown('sw', e)}
								></button>
								<button
									type="button"
									class="crop-handle se"
									aria-label="Resize bottom-right corner"
									onpointerdown={(e) => startInteraction('se', e)}
									onkeydown={(e) => handleCornerKeyDown('se', e)}
								></button>
							</div>
						{/if}
					</div>
				</div>

				<div class="crop-status-row">
					{#if hasSelection}
						<span class="crop-hint">
							<Icon name="crop" size={14} />
							<span>Area selected · {cropWidthPct}% × {cropHeightPct}%</span>
						</span>
						<div class="crop-toolbar-actions">
							<button type="button" class="reset-btn" onclick={() => selectCenterCrop(false)}>
								<span>Center 80%</span>
							</button>
							<button type="button" class="reset-btn" onclick={() => clearCrop(true)}>
								<Icon name="rotate-ccw" size={13} />
								<span>Full image</span>
							</button>
						</div>
					{:else}
						<span class="crop-hint">Drag on image or use crop controls, or send full image.</span>
						<button
							bind:this={selectRegionBtnEl}
							type="button"
							class="reset-btn"
							onclick={() => selectCenterCrop(true)}
						>
							<Icon name="crop" size={13} />
							<span>Select crop region</span>
						</button>
					{/if}
				</div>

				{#if hasSelection && crop}
					<div class="crop-adjust-row" role="group" aria-label="Crop bounds in percent">
						<label class="crop-field">
							<span>Left %</span>
							<input
								type="number"
								min="0"
								max={Math.round((1 - MIN_CROP_FRACTION) * 100)}
								step="1"
								value={cropLeftPct}
								oninput={(e) => handleEdgePercentInput('x', e)}
							/>
						</label>
						<label class="crop-field">
							<span>Top %</span>
							<input
								type="number"
								min="0"
								max={Math.round((1 - MIN_CROP_FRACTION) * 100)}
								step="1"
								value={cropTopPct}
								oninput={(e) => handleEdgePercentInput('y', e)}
							/>
						</label>
						<label class="crop-field">
							<span>Width %</span>
							<input
								type="number"
								min={Math.round(MIN_CROP_FRACTION * 100)}
								max={100 - cropLeftPct}
								step="1"
								value={cropWidthPct}
								oninput={(e) => handleEdgePercentInput('width', e)}
							/>
						</label>
						<label class="crop-field">
							<span>Height %</span>
							<input
								type="number"
								min={Math.round(MIN_CROP_FRACTION * 100)}
								max={100 - cropTopPct}
								step="1"
								value={cropHeightPct}
								oninput={(e) => handleEdgePercentInput('height', e)}
							/>
						</label>
					</div>
				{/if}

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
		flex: 1 1 auto;
		min-block-size: 0;
		max-block-size: 100%;
		overflow-y: auto;
		gap: var(--md-sys-space-3);
		padding: var(--md-sys-space-4);
		padding-block-end: max(var(--md-sys-space-4), env(safe-area-inset-bottom));
	}

	.crop-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		flex-shrink: 0;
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
		grid-template-columns: minmax(0, 1fr);
		place-items: center;
		padding: var(--space-2);
		border-radius: var(--radius-md);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		overflow: hidden;
		min-block-size: 10rem;
		flex-shrink: 0;
	}

	.crop-surface {
		position: relative;
		display: inline-block;
		line-height: 0;
		min-inline-size: 0;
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
		object-fit: contain;
		pointer-events: none;
	}

	.crop-scrim {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		pointer-events: none;
		fill: oklch(0.15 0.004 var(--neutral-hue) / 0.56);
	}

	.crop-box {
		position: absolute;
		box-sizing: border-box;
		border: 2px solid var(--color-info);
		cursor: move;
	}

	.crop-box:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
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

	.crop-handle:focus-visible {
		outline: none;
		box-shadow: none;
	}

	.crop-handle:focus-visible::after {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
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
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-block-size: 1.75rem;
		flex-shrink: 0;
	}

	.crop-toolbar-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
	}

	.crop-adjust-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
		flex-shrink: 0;
	}

	.crop-field {
		display: flex;
		flex-direction: column;
		gap: var(--space-0-5);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.crop-field input {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 2rem;
		padding-inline: var(--space-2);
		padding-block: var(--space-1);
		border: 1px solid var(--color-border-control);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-fg);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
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
		flex-shrink: 0;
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
		border-radius: var(--md-sys-shape-corner-full);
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

	@media (min-width: 30rem) {
		.crop-adjust-row {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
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
