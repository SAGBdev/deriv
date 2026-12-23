<script lang="ts">
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import {
		activeFocusableElement,
		restoreFocusAfterTick,
		type FocusCandidate
	} from '#lib/a11y/focus.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { SampleLoader } from '#lib/ocr/samples.svelte.ts';
	import { SAMPLE_MATH_IMAGES } from '#lib/ocr/samples.ts';
	import type { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import CaptureTabBar from './CaptureTabBar.svelte';
	import DraftCaptureControls from './DraftCaptureControls.svelte';
	import ImageTabBar from './ImageTabBar.svelte';
	import ModeGuide from './ModeGuide.svelte';

	interface Props {
		controller: CanvasController;
		title?: string;
	}

	let { controller, title = 'Deriv math workspace' }: Props = $props();

	const OVERLAY_CULL_MARGIN = 120;

	const images = $derived(controller.images);
	const captureGroups = $derived(controller.captureGroups);
	const captureById = $derived(new Map(captureGroups.map((g) => [g.id, g])));
	const chains = $derived(controller.chains);
	const canvasLabel = $derived(
		`Math scratchpad canvas, ${controller.effectiveMode} mode, ${controller.strokeCount} ${controller.strokeCount === 1 ? 'stroke' : 'strokes'}, ${images.length} ${images.length === 1 ? 'image' : 'images'}, ${captureGroups.length} ${captureGroups.length === 1 ? 'capture' : 'captures'}. Use arrow keys to pan, plus or minus to zoom, 0 to reset view, and Enter in capture mode to capture.`
	);

	let wasDragOver = false;
	$effect(() => {
		const isDragOver = controller.isDragOver;
		if (isDragOver && !wasDragOver) {
			announcePolite('Drop image to place on canvas');
		}
		wasDragOver = isDragOver;
	});

	const visibleChains = $derived.by(() => {
		const canCull = controller.viewportWidth > 0 && controller.viewportHeight > 0;
		const items: { chain: (typeof chains)[number]; x: number; y: number }[] = [];
		for (const chain of chains) {
			const terminalGroup = captureById.get(chain.terminalId);
			const anchorRect = terminalGroup ? terminalGroup.rect : chain.bounds;
			const pillAnchor = worldToScreen(
				anchorRect.x + anchorRect.width,
				anchorRect.y,
				controller.camera
			);
			const x = pillAnchor.x + 8;
			const y = pillAnchor.y;
			if (
				canCull &&
				(x < -OVERLAY_CULL_MARGIN ||
					x > controller.viewportWidth + OVERLAY_CULL_MARGIN ||
					y < -OVERLAY_CULL_MARGIN ||
					y > controller.viewportHeight + OVERLAY_CULL_MARGIN)
			) {
				continue;
			}
			items.push({ chain, x, y });
		}
		return items;
	});

	const sampleLoader = new SampleLoader();
	const focusRegistry = useFocusRegistry();
	let mainEl = $state<HTMLElement | null>(null);
	let canvasEl = $state<HTMLCanvasElement | null>(null);

	$effect(() => {
		controller.setDraftCaptureSettledHandler((outcome, group, announceCancel) => {
			if (outcome === 'committed') {
				const candidates: FocusCandidate[] = [];
				if (group) {
					candidates.push(focusTarget('capture-toggle', group.id));
				}
				candidates.push(
					focusTarget('capture-toggle-selected'),
					focusTarget('inspector-tab-active'),
					focusTarget('mode-guide-action'),
					() => canvasEl,
					() => mainEl
				);
				void restoreFocusAfterTick(candidates, { registry: focusRegistry });
				return;
			}

			if (announceCancel) {
				void restoreFocusAfterTick([() => canvasEl, () => mainEl], { registry: focusRegistry });
				return;
			}

			void restoreFocusAfterTick([activeFocusableElement, () => canvasEl, () => mainEl], {
				registry: focusRegistry
			});
		});

		return () => {
			controller.setDraftCaptureSettledHandler(null);
		};
	});
</script>

<main
	id="workspace-main"
	bind:this={mainEl}
	{@attach focusRegistry?.attach('workspace-main')}
	tabindex="-1"
	aria-label="Math canvas workspace"
	class={['canvas-stage', { 'drag-over': controller.isDragOver }]}
	ondragover={controller.handleDragOver}
	ondragleave={controller.handleDragLeave}
	ondrop={controller.handleDrop}
>
	<h1 class="sr-only">{title}</h1>
	<!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
	<canvas
		bind:this={canvasEl}
		{@attach controller.attachCanvas}
		{@attach focusRegistry?.attach('workspace-canvas')}
		role="application"
		aria-roledescription="interactive math canvas"
		tabindex="0"
		aria-label={canvasLabel}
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
					controller.hasHoverTarget &&
					!controller.spacePressed &&
					!controller.isPanning,
				'capture-cursor':
					controller.effectiveMode === 'capture' &&
					!controller.spacePressed &&
					!controller.isPanning,
				'link-cursor':
					controller.effectiveMode === 'link' && !controller.spacePressed && !controller.isPanning
			}
		]}
		onpointerdown={controller.handlePointerDown}
		onpointermove={controller.handlePointerMove}
		onpointerup={controller.finishPointer}
		onpointercancel={controller.finishPointer}
		onlostpointercapture={controller.finishPointer}
		ondblclick={controller.handleCanvasDblClick}
		onwheel={controller.handleWheel}
	>
		Interactive math scratchpad canvas. Use the toolbar controls or keyboard shortcuts to draw,
		capture regions, and edit recognized LaTeX.
	</canvas>

	<div class="paper-grain" aria-hidden="true"></div>

	{#if controller.isDragOver}
		<div class="drop-overlay">
			<div class="drop-badge">
				<Icon name="image-plus" size={16} />
				<span>Drop image to place on canvas</span>
			</div>
		</div>
	{/if}

	<ModeGuide
		mode={controller.effectiveMode}
		hasSelectedImage={controller.selectedImageIds.length > 0}
		hasDraftCapture={controller.draftCaptureRect !== null}
		onCaptureAction={controller.captureSelectedOrStartDraft}
		onCommitDraft={controller.commitDraftCapture}
	/>

	{#if controller.draftCaptureRect}
		<DraftCaptureControls
			rect={controller.draftCaptureRect}
			camera={controller.camera}
			viewportWidth={controller.viewportWidth}
			viewportHeight={controller.viewportHeight}
			onNudge={controller.nudgeDraftCapture}
			onResize={controller.resizeDraftCapture}
			onCommit={controller.commitDraftCapture}
			onCancel={() => controller.cancelDraftCapture()}
		/>
	{/if}

	{#if !controller.hasContent}
		<div
			class="ui-panel sample-dock"
			role="group"
			aria-label="Try a sample math image"
			onpointerdown={(e) => e.stopPropagation()}
		>
			<span class="sample-dock-label">Try sample</span>
			{#each SAMPLE_MATH_IMAGES as sample (sample.id)}
				<button
					type="button"
					class="ui-btn ui-btn-sm sample-dock-btn"
					disabled={sampleLoader.loadingSampleId !== null}
					onclick={() => void sampleLoader.load(sample, (blob) => controller.importImageBlob(blob))}
					aria-label="{sample.caption} — insert {sample.label} sample"
				>
					<Icon name="image-plus" size={13} />
					<span>{sample.caption}</span>
				</button>
			{/each}
		</div>
	{/if}

	<div
		class="ui-panel pan-controls"
		role="group"
		aria-label="Canvas pan controls"
		onpointerdown={(e) => e.stopPropagation()}
	>
		<button
			type="button"
			class="ui-btn-icon pan-btn pan-up"
			onclick={() => controller.panBy(0, -80)}
			aria-label="Pan canvas up"
			title="Pan up"
		>
			<Icon name="arrow-up" size={14} />
		</button>
		<button
			type="button"
			class="ui-btn-icon pan-btn pan-left"
			onclick={() => controller.panBy(-80, 0)}
			aria-label="Pan canvas left"
			title="Pan left"
		>
			<Icon name="arrow-left" size={14} />
		</button>
		<button
			type="button"
			class="ui-btn-icon pan-btn pan-reset"
			onclick={controller.resetView}
			aria-label="Reset canvas view"
			title="Reset view (0)"
		>
			<Icon name="rotate-ccw" size={13} />
		</button>
		<button
			type="button"
			class="ui-btn-icon pan-btn pan-right"
			onclick={() => controller.panBy(80, 0)}
			aria-label="Pan canvas right"
			title="Pan right"
		>
			<Icon name="arrow-right" size={14} />
		</button>
		<button
			type="button"
			class="ui-btn-icon pan-btn pan-down"
			onclick={() => controller.panBy(0, 80)}
			aria-label="Pan canvas down"
			title="Pan down"
		>
			<Icon name="arrow-down" size={14} />
		</button>
	</div>

	<ImageTabBar
		{images}
		camera={controller.camera}
		state={{
			selectedIds: controller.selectedImageSet,
			movingImageId: controller.movingImageId,
			viewportWidth: controller.viewportWidth,
			viewportHeight: controller.viewportHeight
		}}
		actions={{
			onSelect: controller.selectImage,
			onStartDrag: controller.startImageHandleDrag,
			onMoveDrag: controller.moveHandleDrag,
			onFinishDrag: controller.finishHandleDrag,
			onToggleMoveMode: (id: string) => {
				if (!controller.consumeLastHandleDragMoved()) {
					controller.toggleImageMoveMode(id);
				}
			},
			onNudgeImage: controller.nudgeImage,
			onExitMoveMode: () => controller.exitMoveMode(),
			onDelete: controller.deleteImage
		}}
	/>

	<CaptureTabBar
		groups={captureGroups}
		camera={controller.camera}
		state={{
			selectedIds: controller.selectedCaptureSet,
			openIds: controller.openCaptureSet,
			zoomedCaptureId: controller.zoomedCaptureId,
			copiedCaptureId: controller.copiedCaptureId,
			movingCaptureId: controller.movingCaptureId,
			linkingFromCaptureId: controller.linkingFromCaptureId,
			eligibleLinkTargets: controller.linkingFromCaptureId
				? controller.getEligibleLinkTargets(controller.linkingFromCaptureId)
				: [],
			viewportWidth: controller.viewportWidth,
			viewportHeight: controller.viewportHeight
		}}
		actions={{
			onSelect: controller.selectCapture,
			onStartDrag: controller.startHandleDrag,
			onMoveDrag: controller.moveHandleDrag,
			onFinishDrag: controller.finishHandleDrag,
			onStartLink: controller.startHandleLinkDrag,
			onMoveLink: controller.moveHandleLinkDrag,
			onFinishLink: controller.finishHandleLinkDrag,
			onToggleMoveMode: (id: string) => {
				if (!controller.consumeLastHandleDragMoved()) {
					controller.toggleMoveMode(id);
				}
			},
			onNudgeCapture: controller.nudgeCapture,
			onExitMoveMode: () => controller.exitMoveMode(),
			onToggleLinkPicker: (id: string) => {
				if (!controller.consumeLastLinkDragMoved()) {
					controller.toggleLinkPicker(id);
				}
			},
			onCompleteLink: controller.completeLinkSelection,
			onCancelLinkPicker: () => controller.cancelLinkPicker(),
			onRerun: controller.rerunCaptureGroup,
			onCopy: (group: CaptureGroup) => void controller.copyForLlm(group),
			onToggleZoom: controller.toggleCaptureZoom,
			onDelete: controller.deleteCaptureGroup,
			onToggleOpen: controller.toggleCapturePopover
		}}
	/>

	{#each visibleChains as { chain, x, y } (chain.id)}
		<button
			type="button"
			class={['ui-btn', 'ui-btn-sm', 'chain-pill', { active: controller.openChainId === chain.id }]}
			style:transform="translate3d({x}px, {y}px, 0)"
			aria-pressed={controller.openChainId === chain.id}
			aria-label={`Toggle joined group of ${chain.orderedIds.length} captures`}
			title="Open joined multiline output"
			onpointerdown={(e) => e.stopPropagation()}
			onclick={() => controller.toggleChainPopover(chain.id)}
		>
			<Icon name="link-2" size={13} />
			<span>{chain.orderedIds.length}</span>
		</button>
	{/each}
</main>

<style>
	/* Elevated main canvas sheet sitting on top of the shell/gutter */
	.canvas-stage {
		position: relative;
		z-index: var(--z-canvas);
		flex: 1;
		min-width: 0;
		min-height: 0;
		margin: 0 8px 8px;
		border-radius: var(--md-sys-shape-corner-large);
		border: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface);
		box-shadow: var(--md-sys-elevation-level2);
		overflow: hidden;
	}

	.canvas-stage:focus {
		outline: none;
	}

	.canvas-stage:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: -2px;
	}

	.canvas-stage.drag-over {
		border-color: var(--md-sys-color-secondary);
		box-shadow:
			var(--md-sys-elevation-level3),
			inset 0 0 0 2px color-mix(in oklch, var(--md-sys-color-secondary) 45%, transparent);
	}

	.canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		cursor: crosshair;
		background-color: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		--canvas-dot-color: var(--color-canvas-dot);
		--canvas-selection-stroke: var(--md-sys-color-secondary);
		--canvas-selection-fill: var(--color-selection-fill);
		--canvas-chain-color: var(--md-sys-color-tertiary);
	}

	.canvas:focus {
		outline: none;
	}

	.canvas:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: -2px;
		box-shadow: none;
	}

	.pan-controls {
		position: absolute;
		inset-block-start: var(--md-sys-space-2-5);
		inset-inline-start: var(--md-sys-space-2-5);
		z-index: var(--z-stage-control);
		display: grid;
		grid-template-areas:
			'. up .'
			'left reset right'
			'. down .';
		grid-template-columns: repeat(3, 1.625rem);
		grid-template-rows: repeat(3, 1.625rem);
		gap: var(--md-sys-space-0-5);
		padding: var(--md-sys-space-1-5);
		background: color-mix(in oklch, var(--md-sys-color-surface-container-lowest) 94%, transparent);
		backdrop-filter: blur(8px);
	}

	.pan-btn {
		border-radius: var(--md-sys-shape-corner-extra-small);
	}

	.pan-up {
		grid-area: up;
	}

	.pan-down {
		grid-area: down;
	}

	.pan-left {
		grid-area: left;
	}

	.pan-right {
		grid-area: right;
	}

	.pan-reset {
		grid-area: reset;
		color: var(--md-sys-color-on-surface-subtle);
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

	.canvas.link-cursor {
		cursor: crosshair;
	}

	.chain-pill {
		position: absolute;
		left: 0;
		top: 0;
		z-index: var(--z-stage-pill);
		will-change: transform;
		gap: 4px;
		padding-inline: 8px;
		border-color: color-mix(in oklch, var(--md-sys-color-tertiary) 45%, transparent);
		background: var(--md-sys-color-tertiary-container);
		color: var(--md-sys-color-on-tertiary-container);
		font-weight: 600;
		box-shadow: var(--md-sys-elevation-level1);
	}

	.chain-pill:hover,
	.chain-pill.active {
		background: var(--md-sys-color-tertiary);
		border-color: color-mix(in oklch, var(--md-sys-color-tertiary) 45%, transparent);
		color: var(--md-sys-color-on-primary);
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
			border-radius: var(--md-sys-shape-corner-large);
		}
	}

	.drop-overlay {
		position: absolute;
		inset: 0;
		z-index: var(--z-chrome);
		display: flex;
		align-items: center;
		justify-content: center;
		pointer-events: none;
		background: color-mix(in oklch, var(--md-sys-color-secondary) 6%, transparent);
	}

	.drop-badge {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3-5);
		border-radius: var(--md-sys-shape-corner-full);
		border: 1px solid color-mix(in oklch, var(--md-sys-color-secondary) 45%, transparent);
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-secondary);
		font-size: var(--text-sm);
		font-weight: 600;
		box-shadow: var(--md-sys-elevation-level2);
	}

	.sample-dock {
		position: absolute;
		inset-block-start: var(--md-sys-space-2-5);
		inset-inline-end: var(--md-sys-space-2-5);
		z-index: var(--z-stage-control);
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1);
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-3);
		border-radius: var(--md-sys-shape-corner-full);
		background: color-mix(in oklch, var(--md-sys-color-surface-container-lowest) 94%, transparent);
		backdrop-filter: blur(8px);
	}

	.sample-dock-label {
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
		padding-inline-end: var(--md-sys-space-1);
	}

	.sample-dock-btn {
		gap: var(--md-sys-space-1);
		min-inline-size: 24px;
		min-block-size: 2rem;
		padding-inline: var(--md-sys-space-3);
	}

	.sample-dock-btn:disabled {
		opacity: 0.5;
		cursor: wait;
	}
</style>
