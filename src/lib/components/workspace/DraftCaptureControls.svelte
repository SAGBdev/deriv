<script lang="ts">
	import { isFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera, Rect } from '#lib/canvas/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { DRAFT_CAPTURE_STEP_PX } from '#lib/workspace/canvas-draft-capture.ts';

	interface Props {
		rect: Rect;
		camera: Camera;
		viewportWidth: number;
		viewportHeight: number;
		onNudge: (dx: number, dy: number) => void;
		onResize: (dw: number, dh: number) => void;
		onCommit: () => void;
		onCancel: () => void;
	}

	const STEP_PX = DRAFT_CAPTURE_STEP_PX;
	const EDGE_MARGIN = 12;

	let {
		rect,
		camera,
		viewportWidth,
		viewportHeight,
		onNudge,
		onResize,
		onCommit,
		onCancel
	}: Props = $props();

	const position = $derived.by(() => {
		const bottomCenter = worldToScreen(rect.x + rect.width / 2, rect.y + rect.height, camera);
		const x =
			viewportWidth > 0
				? Math.min(Math.max(bottomCenter.x, EDGE_MARGIN + 140), viewportWidth - EDGE_MARGIN - 140)
				: bottomCenter.x;
		const y =
			viewportHeight > 0
				? Math.min(Math.max(bottomCenter.y + 10, EDGE_MARGIN), viewportHeight - 96)
				: bottomCenter.y + 10;
		return { x, y };
	});

	function preserveNonBodyFocus(): HTMLElement | null {
		return document.activeElement instanceof HTMLElement &&
			document.activeElement !== document.body &&
			isFocusableElement(document.activeElement)
			? document.activeElement
			: null;
	}

	function handleCommit() {
		onCommit();
		void restoreFocusAfterTick([
			preserveNonBodyFocus,
			'.capture-tab.selected .toggle-capture-btn',
			'.inspector-tab.active',
			'.mode-guide .guide-action',
			'canvas',
			'#workspace-main'
		]);
	}

	function handleCancel() {
		onCancel();
		void restoreFocusAfterTick([preserveNonBodyFocus, 'canvas', '#workspace-main']);
	}
</script>

<div
	class="draft-capture-anchor"
	role="presentation"
	style:transform="translate3d({position.x}px, {position.y}px, 0) translateX(-50%)"
	onpointerdown={(e) => e.stopPropagation()}
>
	<div class="inline-panel draft-panel" role="group" aria-label="Draft capture box controls">
		<div class="control-cluster" role="group" aria-label="Move capture box">
			<button
				type="button"
				class="inline-btn"
				data-draft-control
				onclick={() => onNudge(0, -STEP_PX)}
				aria-label="Move capture box up"
				title="Move up (ArrowUp)"
			>
				<Icon name="arrow-up" size={13} />
			</button>
			<button
				type="button"
				class="inline-btn"
				data-draft-control
				onclick={() => onNudge(0, STEP_PX)}
				aria-label="Move capture box down"
				title="Move down (ArrowDown)"
			>
				<Icon name="arrow-down" size={13} />
			</button>
			<button
				type="button"
				class="inline-btn"
				data-draft-control
				onclick={() => onNudge(-STEP_PX, 0)}
				aria-label="Move capture box left"
				title="Move left (ArrowLeft)"
			>
				<Icon name="arrow-left" size={13} />
			</button>
			<button
				type="button"
				class="inline-btn"
				data-draft-control
				onclick={() => onNudge(STEP_PX, 0)}
				aria-label="Move capture box right"
				title="Move right (ArrowRight)"
			>
				<Icon name="arrow-right" size={13} />
			</button>
		</div>

		<span class="panel-divider" aria-hidden="true"></span>

		<div class="control-cluster" role="group" aria-label="Resize capture box">
			<button
				type="button"
				class="inline-btn resize-btn"
				data-draft-control
				onclick={() => onResize(-STEP_PX, 0)}
				aria-label="Narrower capture box"
				title="Narrower (Shift+ArrowLeft)"
			>
				W−
			</button>
			<button
				type="button"
				class="inline-btn resize-btn"
				data-draft-control
				onclick={() => onResize(STEP_PX, 0)}
				aria-label="Wider capture box"
				title="Wider (Shift+ArrowRight)"
			>
				W+
			</button>
			<button
				type="button"
				class="inline-btn resize-btn"
				data-draft-control
				onclick={() => onResize(0, -STEP_PX)}
				aria-label="Shorter capture box"
				title="Shorter (Shift+ArrowUp)"
			>
				H−
			</button>
			<button
				type="button"
				class="inline-btn resize-btn"
				data-draft-control
				onclick={() => onResize(0, STEP_PX)}
				aria-label="Taller capture box"
				title="Taller (Shift+ArrowDown)"
			>
				H+
			</button>
		</div>

		<span class="panel-divider" aria-hidden="true"></span>

		<button
			type="button"
			class="inline-primary-btn"
			onclick={handleCommit}
			aria-label="Run OCR on capture box"
			title="Run OCR (Enter)"
		>
			Run OCR
		</button>
		<button
			type="button"
			class="inline-done-btn"
			onclick={handleCancel}
			aria-label="Cancel draft capture box"
			title="Cancel (Escape)"
		>
			Cancel
		</button>
	</div>
</div>

<style>
	.draft-capture-anchor {
		position: absolute;
		inset-inline-start: 0;
		inset-block-start: 0;
		z-index: 28;
		will-change: transform;
		pointer-events: auto;
	}

	.inline-panel {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--md-sys-space-1);
		padding: var(--md-sys-space-2);
		background: var(--md-sys-color-surface-container-lowest);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-medium);
		box-shadow: var(--md-sys-elevation-level2);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface);
		max-inline-size: calc(100vw - var(--md-sys-space-4));
	}

	.control-cluster {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1);
	}

	.panel-divider {
		inline-size: 1px;
		block-size: 1.125rem;
		background: var(--md-sys-color-outline-variant);
		margin-inline: var(--md-sys-space-0-5);
	}

	.inline-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-inline-size: 1.625rem;
		min-block-size: 1.625rem;
		padding-block: 0;
		padding-inline: var(--md-sys-space-1);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface-variant);
		font-size: var(--text-xs);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		line-height: var(--leading-tight);
		cursor: pointer;
	}

	.inline-btn:hover {
		background: var(--md-sys-color-surface-container-high);
		border-color: var(--md-sys-color-outline-strong);
		color: var(--md-sys-color-on-surface);
	}

	.inline-primary-btn {
		min-inline-size: 24px;
		min-block-size: 1.625rem;
		border: 1px solid var(--md-sys-color-secondary);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-secondary);
		color: var(--md-sys-color-on-secondary);
		font-size: var(--text-xs);
		font-weight: 600;
		line-height: var(--leading-tight);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
		cursor: pointer;
	}

	.inline-primary-btn:hover {
		opacity: 0.9;
	}

	.inline-done-btn {
		min-inline-size: 24px;
		min-block-size: 1.625rem;
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
		cursor: pointer;
	}

	.inline-done-btn:hover {
		background: var(--md-sys-color-surface);
		border-color: var(--md-sys-color-outline-strong);
	}

	.inline-btn:focus-visible,
	.inline-primary-btn:focus-visible,
	.inline-done-btn:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
	}
</style>
