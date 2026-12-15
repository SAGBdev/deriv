<script lang="ts">
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import type { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';
	import CanvasHint from './CanvasHint.svelte';
	import CapturePopover from './CapturePopover.svelte';
	import CaptureTabBar from './CaptureTabBar.svelte';
	import ModeGuide from './ModeGuide.svelte';

	interface Props {
		controller: CanvasController;
		activeProviderLabel: string;
	}

	let { controller, activeProviderLabel }: Props = $props();

	const stageWidth = $derived(
		controller.viewportWidth || (typeof window !== 'undefined' ? window.innerWidth : 0)
	);
	const stageHeight = $derived(
		controller.viewportHeight || (typeof window !== 'undefined' ? window.innerHeight : 0)
	);
	const captureGroups = $derived(controller.captureGroups);
</script>

<main
	class={['canvas-stage', { 'drag-over': controller.isDragOver }]}
	ondragover={controller.handleDragOver}
	ondragleave={controller.handleDragLeave}
	ondrop={controller.handleDrop}
>
	<canvas
		{@attach controller.attachCanvas}
		class={[
			'canvas',
			{
				'pan-cursor': controller.spacePressed || controller.isPanning,
				'select-cursor':
					controller.effectiveMode === 'select' &&
					!controller.spacePressed &&
					!controller.isPanning,
				'select-hover-cursor':
					controller.effectiveMode === 'select' &&
					controller.hoveredCaptureId !== null &&
					!controller.spacePressed &&
					!controller.isPanning,
				'capture-cursor':
					controller.effectiveMode === 'capture' &&
					!controller.spacePressed &&
					!controller.isPanning
			}
		]}
		onpointerdown={controller.handlePointerDown}
		onpointermove={controller.handlePointerMove}
		onpointerup={controller.finishPointer}
		onpointercancel={controller.finishPointer}
		ondblclick={controller.handleCanvasDblClick}
		onwheel={controller.handleWheel}
	></canvas>

	<div class="paper-grain" aria-hidden="true"></div>

	<ModeGuide mode={controller.effectiveMode} />
	<CanvasHint mode={controller.effectiveMode} />

	{#each captureGroups as group (group.id)}
		{#if group.open && !group.zoomed}
			<CapturePopover
				{group}
				camera={controller.camera}
				{stageWidth}
				{stageHeight}
				effectiveMode={controller.effectiveMode}
				{activeProviderLabel}
				isTransitioning={controller.transitioningCaptureId === group.id}
				onLatexChange={(latex: string) => controller.updateCaptureLatex(group.id, latex)}
				onDblClick={(e: MouseEvent) => controller.handlePopoverDblClick(e, group)}
				onRerun={() => controller.rerunCaptureGroup(group)}
				onCopy={() => void controller.copyForLlm(group)}
				onToggleZoom={() => controller.toggleCaptureZoom(group.id)}
				onDelete={() => controller.deleteCaptureGroup(group.id)}
				onClose={() => controller.closePopover(group.id)}
			/>
		{/if}
	{/each}

	<CaptureTabBar
		groups={captureGroups}
		selectedIds={controller.selectedCaptureSet}
		camera={controller.camera}
		onSelect={controller.selectCapture}
		onStartDrag={controller.startHandleDrag}
		onMoveDrag={controller.moveHandleDrag}
		onFinishDrag={controller.finishHandleDrag}
		onRerun={controller.rerunCaptureGroup}
		onCopy={(group: CaptureGroup) => void controller.copyForLlm(group)}
		onToggleZoom={controller.toggleCaptureZoom}
		onDelete={controller.deleteCaptureGroup}
		onToggleOpen={controller.toggleCapturePopover}
	/>
</main>

<style>
	/* Elevated main canvas sheet sitting on top of the shell/gutter */
	.canvas-stage {
		position: relative;
		z-index: 10;
		flex: 1;
		min-width: 0;
		min-height: 0;
		margin: 0 8px 8px;
		border-radius: var(--radius-sheet-sm);
		border: 1px solid var(--color-border-subtle);
		background: var(--color-bg);
		box-shadow: var(--shadow-sheet);
		overflow: hidden;
	}

	.canvas-stage.drag-over {
		border-color: var(--color-info);
		box-shadow:
			var(--shadow-sheet),
			inset 0 0 0 2px color-mix(in oklch, var(--color-info) 45%, transparent);
	}

	.canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: crosshair;
		background-color: var(--color-bg);
		color: var(--color-fg);
		caret-color: var(--color-canvas-dot);
		accent-color: var(--color-info);
		text-decoration-color: var(--color-selection-fill);
	}

	.canvas.pan-cursor {
		cursor: grab;
	}

	.canvas.select-cursor {
		cursor: default;
	}

	.canvas.select-hover-cursor {
		cursor: pointer;
	}

	.canvas.capture-cursor {
		cursor: cell;
	}

	/* Subtle warm-paper grain texture over the canvas */
	.paper-grain {
		position: absolute;
		inset: 0;
		pointer-events: none;
		opacity: var(--grain-opacity);
		background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 160 160' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
		background-size: 160px 160px;
	}

	@media (min-width: 768px) {
		.canvas-stage {
			margin: 12px 12px 12px 0;
			border-radius: var(--radius-sheet);
		}
	}
</style>
