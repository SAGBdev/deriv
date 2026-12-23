<script lang="ts">
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { activeFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { CanvasImage } from '#lib/workspace/types.ts';
	import type { ImageTabBarActions, ImageTabBarState } from './contracts.ts';

	interface Props {
		images: CanvasImage[];
		camera: Camera;
		state: ImageTabBarState;
		actions: ImageTabBarActions;
	}

	const OVERLAY_CULL_MARGIN = 120;

	let { images, camera, state: tabState, actions }: Props = $props();

	const movingImageId = $derived(tabState.movingImageId ?? null);
	const viewportWidth = $derived(tabState.viewportWidth ?? 0);
	const viewportHeight = $derived(tabState.viewportHeight ?? 0);

	const focusRegistry = useFocusRegistry();

	function restoreImageButton(imageId: string, preserveActive = false) {
		const target = focusTarget('image-drag-handle', imageId);
		void restoreFocusAfterTick(
			preserveActive
				? [
						activeFocusableElement,
						target,
						focusTarget('workspace-canvas'),
						focusTarget('workspace-main')
					]
				: [target, focusTarget('workspace-canvas'), focusTarget('workspace-main')],
			{ registry: focusRegistry }
		);
	}

	let handledMoveExitId: string | null = null;

	function handleExitMoveMode(imageId: string) {
		handledMoveExitId = imageId;
		actions.onExitMoveMode?.();
		restoreImageButton(imageId, false);
	}

	function handleDeleteImage(imageId: string) {
		actions.onDelete(imageId);
		void restoreFocusAfterTick(
			[
				focusTarget('image-drag-handle'),
				focusTarget('workspace-canvas'),
				focusTarget('workspace-main')
			],
			{ registry: focusRegistry }
		);
	}

	let prevMovingId: string | null = null;
	$effect(() => {
		const current = movingImageId;
		if (prevMovingId && current === null) {
			if (handledMoveExitId === prevMovingId) {
				handledMoveExitId = null;
			} else {
				restoreImageButton(prevMovingId, true);
			}
		} else if (current !== null && handledMoveExitId !== null) {
			handledMoveExitId = null;
		}
		prevMovingId = current;
	});

	let activeHandleImageId = $state<string | null>(null);

	function startDragHandle(e: PointerEvent, image: CanvasImage) {
		activeHandleImageId = image.id;
		actions.onStartDrag(e, image);
	}

	function finishDragHandle(e: PointerEvent, imageId: string, onlyIfActive = false) {
		if (onlyIfActive && activeHandleImageId !== imageId) return;
		if (activeHandleImageId === imageId) activeHandleImageId = null;
		actions.onFinishDrag(e);
	}

	const visibleImages = $derived.by(() => {
		const canCull = viewportWidth > 0 && viewportHeight > 0;
		const items: { image: CanvasImage; index: number; x: number; y: number }[] = [];
		for (let i = 0; i < images.length; i++) {
			const image = images[i];
			const anchor = worldToScreen(image.rect.x + image.rect.width / 2, image.rect.y, camera);
			const keepMounted = image.id === movingImageId || image.id === activeHandleImageId;
			if (canCull && !keepMounted) {
				const screenLeft = (image.rect.x - camera.x) * camera.zoom;
				const screenTop = (image.rect.y - camera.y) * camera.zoom;
				const screenRight = screenLeft + image.rect.width * camera.zoom;
				const screenBottom = screenTop + image.rect.height * camera.zoom;
				if (
					screenRight < -OVERLAY_CULL_MARGIN ||
					screenLeft > viewportWidth + OVERLAY_CULL_MARGIN ||
					screenBottom < -OVERLAY_CULL_MARGIN ||
					screenTop > viewportHeight + OVERLAY_CULL_MARGIN
				) {
					continue;
				}
			}
			items.push({ image, index: i + 1, x: anchor.x, y: anchor.y });
		}
		return items;
	});
</script>

{#if visibleImages.length > 0}
	<div class="image-tabs">
		{#each visibleImages as { image, index, x, y } (image.id)}
			{@const isMoving = movingImageId === image.id}
			{@const isSelected = tabState.selectedIds.has(image.id) || isMoving}
			<div
				class="image-tab-anchor"
				data-image-id={image.id}
				role="presentation"
				style:transform="translate3d({x}px, {y + 10}px, 0) translate(-50%, 0)"
				onpointerdown={(e) => e.stopPropagation()}
				onclick={() => actions.onSelect(image.id)}
			>
				<div
					class={[
						'ui-panel',
						'ui-btn-group',
						'image-tab',
						{
							selected: isSelected
						}
					]}
					role="group"
					aria-label={`Image ${index} actions`}
				>
					<button
						type="button"
						class={['ui-btn-icon', 'tab-btn', 'tab-drag-handle', { active: isMoving }]}
						{@attach focusRegistry?.attach('image-drag-handle', image.id)}
						onpointerdown={(e) => startDragHandle(e, image)}
						onpointermove={actions.onMoveDrag}
						onpointerup={(e) => finishDragHandle(e, image.id)}
						onpointercancel={(e) => finishDragHandle(e, image.id)}
						onlostpointercapture={(e) => finishDragHandle(e, image.id, true)}
						onclick={() => actions.onToggleMoveMode?.(image.id)}
						aria-pressed={isMoving}
						aria-label={`Move image ${index}`}
						title="Drag or click to move with keys"
					>
						<Icon name="grip-vertical" size={14} />
					</button>
					<button
						type="button"
						class={['ui-btn-icon', 'tab-btn', { active: isSelected && !isMoving }]}
						onclick={(e) => {
							e.stopPropagation();
							actions.onSelect(image.id);
						}}
						aria-pressed={isSelected}
						aria-label={`Select image ${index}`}
						title="Select image"
					>
						<Icon name="select" size={14} />
					</button>
					<button
						type="button"
						class="ui-btn-icon ui-btn-danger tab-btn delete-image-btn"
						onclick={(e) => {
							e.stopPropagation();
							handleDeleteImage(image.id);
						}}
						aria-label={`Delete image ${index}`}
						title="Delete image"
					>
						<Icon name="trash" size={14} />
					</button>
				</div>

				{#if isMoving}
					<div
						class="ui-panel inline-panel move-panel"
						role="group"
						aria-label={`Move image ${index} controls`}
					>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeImage?.(image.id, 0, -24)}
							aria-label={`Move image ${index} up`}
							title="Move up (ArrowUp)"
						>
							<Icon name="arrow-up" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeImage?.(image.id, 0, 24)}
							aria-label={`Move image ${index} down`}
							title="Move down (ArrowDown)"
						>
							<Icon name="arrow-down" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeImage?.(image.id, -24, 0)}
							aria-label={`Move image ${index} left`}
							title="Move left (ArrowLeft)"
						>
							<Icon name="arrow-left" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeImage?.(image.id, 24, 0)}
							aria-label={`Move image ${index} right`}
							title="Move right (ArrowRight)"
						>
							<Icon name="arrow-right" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn ui-btn-sm inline-done-btn"
							onclick={() => handleExitMoveMode(image.id)}
							aria-label={`Done moving image ${index}`}
						>
							Done
						</button>
					</div>
				{/if}
			</div>
		{/each}
	</div>
{/if}

<style>
	.image-tabs {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: var(--z-stage-tab);
		overflow: hidden;
	}

	.image-tab-anchor {
		position: absolute;
		inset-inline-start: 0;
		inset-block-start: 0;
		pointer-events: auto;
		will-change: transform;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--md-sys-space-1);
	}

	.image-tab {
		display: inline-flex;
		align-items: stretch;
		border-color: var(--md-sys-color-outline);
		opacity: 1;
		transition:
			opacity var(--motion) ease,
			border-color var(--motion) ease,
			box-shadow var(--motion) ease;
	}

	.image-tab:hover:not(.selected) {
		border-color: var(--md-sys-color-outline-strong);
	}

	.image-tab.selected {
		border-color: var(--md-sys-color-secondary);
		box-shadow:
			0 0 0 2px color-mix(in oklch, var(--md-sys-color-secondary) 28%, transparent),
			var(--md-sys-elevation-level1);
	}

	.image-tab :global(.ui-btn-icon) {
		inline-size: 34px;
		block-size: 32px;
	}

	.image-tab :global(.ui-btn-icon:first-child) {
		border-start-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.image-tab :global(.ui-btn-icon:last-child) {
		border-start-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.tab-btn.active {
		background: var(--md-sys-color-secondary-container);
		color: var(--md-sys-color-secondary);
	}

	.tab-drag-handle {
		cursor: grab;
		touch-action: none;
	}

	.tab-drag-handle:active {
		cursor: grabbing;
	}

	.inline-panel {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-1);
		padding: var(--md-sys-space-2);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface);
	}

	.inline-btn {
		inline-size: 1.625rem;
		block-size: 1.625rem;
		border-color: var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface);
	}

	.inline-btn:hover {
		background: var(--md-sys-color-surface-container-high);
		border-color: var(--md-sys-color-outline-strong);
	}

	.inline-done-btn {
		min-block-size: 1.625rem;
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface-container-high);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
	}

	.inline-done-btn:hover {
		background: var(--md-sys-color-surface);
	}
</style>
