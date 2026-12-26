<script lang="ts" generics="T extends { id: string; rect: Rect }">
	import type { Snippet } from 'svelte';
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { activeFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera, Rect } from '#lib/canvas/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		kind: 'capture' | 'image';
		items: readonly T[];
		camera: Camera;
		selectedIds: ReadonlySet<string>;
		movingItemId?: string | null;
		viewportWidth?: number;
		viewportHeight?: number;
		getTabClasses?: (item: T, state: { isSelected: boolean; isMoving: boolean }) => string[];
		onSelect: (id: string) => void;
		onStartDrag: (e: PointerEvent, item: T) => void;
		onMoveDrag: (e: PointerEvent) => void;
		onFinishDrag: (e: PointerEvent) => void;
		onToggleMoveMode?: (id: string) => void;
		onNudge?: (id: string, dx: number, dy: number) => void;
		onExitMoveMode?: () => void;
		itemActions: Snippet<[{ item: T; index: number; isSelected: boolean; isMoving: boolean }]>;
	}

	const OVERLAY_CULL_MARGIN = 120;

	let {
		kind,
		items,
		camera,
		selectedIds,
		movingItemId = null,
		viewportWidth = 0,
		viewportHeight = 0,
		getTabClasses,
		onSelect,
		onStartDrag,
		onMoveDrag,
		onFinishDrag,
		onToggleMoveMode,
		onNudge,
		onExitMoveMode,
		itemActions
	}: Props = $props();

	const focusRegistry = useFocusRegistry();
	const dragHandleTargetId = $derived(
		kind === 'capture' ? ('capture-drag-handle' as const) : ('image-drag-handle' as const)
	);
	const kindLabel = $derived(kind === 'capture' ? 'Capture' : 'Image');

	function restoreMoveHandle(itemId: string, preserveActive = false) {
		const target = focusTarget(dragHandleTargetId, itemId);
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

	function handleExitMoveMode(itemId: string) {
		handledMoveExitId = itemId;
		onExitMoveMode?.();
		restoreMoveHandle(itemId, false);
	}

	let prevMovingId: string | null = null;
	$effect(() => {
		const current = movingItemId;
		if (prevMovingId && current === null) {
			if (handledMoveExitId === prevMovingId) {
				handledMoveExitId = null;
			} else {
				restoreMoveHandle(prevMovingId, true);
			}
		} else if (current !== null && handledMoveExitId !== null) {
			handledMoveExitId = null;
		}
		prevMovingId = current;
	});

	let activeHandleId = $state<string | null>(null);

	function startDragHandle(e: PointerEvent, item: T) {
		activeHandleId = item.id;
		onStartDrag(e, item);
	}

	function finishDragHandle(e: PointerEvent, itemId: string, onlyIfActive = false) {
		if (onlyIfActive && activeHandleId !== itemId) return;
		if (activeHandleId === itemId) activeHandleId = null;
		onFinishDrag(e);
	}

	const visibleItems = $derived.by(() => {
		const canCull = viewportWidth > 0 && viewportHeight > 0;
		const result: { item: T; index: number; x: number; y: number }[] = [];
		for (let i = 0; i < items.length; i++) {
			const item = items[i];
			const anchorY = kind === 'capture' ? item.rect.y + item.rect.height : item.rect.y;
			const anchor = worldToScreen(item.rect.x + item.rect.width / 2, anchorY, camera);
			const keepMounted = item.id === movingItemId || item.id === activeHandleId;
			if (canCull && !keepMounted) {
				const screenLeft = (item.rect.x - camera.x) * camera.zoom;
				const screenTop = (item.rect.y - camera.y) * camera.zoom;
				const screenRight = screenLeft + item.rect.width * camera.zoom;
				const screenBottom = screenTop + item.rect.height * camera.zoom;
				if (
					screenRight < -OVERLAY_CULL_MARGIN ||
					screenLeft > viewportWidth + OVERLAY_CULL_MARGIN ||
					screenBottom < -OVERLAY_CULL_MARGIN ||
					screenTop > viewportHeight + OVERLAY_CULL_MARGIN
				) {
					continue;
				}
			}
			result.push({ item, index: i + 1, x: anchor.x, y: anchor.y });
		}
		return result;
	});
</script>

{#if visibleItems.length > 0}
	<div class={['canvas-item-tabs', `${kind}-tabs`]}>
		{#each visibleItems as { item, index, x, y } (item.id)}
			{@const isMoving = movingItemId === item.id}
			{@const isSelected = selectedIds.has(item.id) || isMoving}
			{@const extraClasses = getTabClasses?.(item, { isSelected, isMoving }) ?? []}
			{@const transform =
				kind === 'capture'
					? `translate3d(${x}px, ${y - 10}px, 0) translate(-50%, -100%)`
					: `translate3d(${x}px, ${y + 10}px, 0) translate(-50%, 0)`}
			<div
				class={['canvas-item-tab-anchor', `${kind}-tab-anchor`]}
				data-capture-id={kind === 'capture' ? item.id : undefined}
				data-image-id={kind === 'image' ? item.id : undefined}
				role="presentation"
				style:transform
				onpointerdown={(e) => e.stopPropagation()}
				onclick={() => onSelect(item.id)}
			>
				<div
					class={[
						'ui-panel',
						'ui-btn-group',
						'canvas-item-tab',
						`${kind}-tab`,
						{ selected: isSelected },
						...extraClasses
					]}
					role="group"
					aria-label={`${kindLabel} ${index} actions`}
				>
					<button
						type="button"
						class={['ui-btn-icon', 'tab-btn', 'tab-drag-handle', { active: isMoving }]}
						{@attach focusRegistry?.attach(dragHandleTargetId, item.id)}
						onpointerdown={(e) => startDragHandle(e, item)}
						onpointermove={onMoveDrag}
						onpointerup={(e) => finishDragHandle(e, item.id)}
						onpointercancel={(e) => finishDragHandle(e, item.id)}
						onlostpointercapture={(e) => finishDragHandle(e, item.id, true)}
						onclick={() => onToggleMoveMode?.(item.id)}
						aria-pressed={isMoving}
						aria-label={`Move ${kind} ${index}`}
						title="Drag or click to move with keys"
					>
						<Icon name="grip-vertical" size={14} />
					</button>
					{@render itemActions({ item, index, isSelected, isMoving })}
				</div>

				{#if isMoving}
					<div
						class="ui-panel ui-inline-panel inline-panel move-panel"
						role="group"
						aria-label={`Move ${kind} ${index} controls`}
					>
						<button
							type="button"
							class="ui-btn-icon ui-inline-btn inline-btn"
							onclick={() => onNudge?.(item.id, 0, -24)}
							aria-label={`Move ${kind} ${index} up`}
							title="Move up (ArrowUp)"
						>
							<Icon name="arrow-up" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon ui-inline-btn inline-btn"
							onclick={() => onNudge?.(item.id, 0, 24)}
							aria-label={`Move ${kind} ${index} down`}
							title="Move down (ArrowDown)"
						>
							<Icon name="arrow-down" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon ui-inline-btn inline-btn"
							onclick={() => onNudge?.(item.id, -24, 0)}
							aria-label={`Move ${kind} ${index} left`}
							title="Move left (ArrowLeft)"
						>
							<Icon name="arrow-left" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon ui-inline-btn inline-btn"
							onclick={() => onNudge?.(item.id, 24, 0)}
							aria-label={`Move ${kind} ${index} right`}
							title="Move right (ArrowRight)"
						>
							<Icon name="arrow-right" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn ui-btn-sm ui-inline-done-btn inline-done-btn"
							onclick={() => handleExitMoveMode(item.id)}
							aria-label={`Done moving ${kind} ${index}`}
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
	.canvas-item-tabs {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: var(--z-stage-tab);
		overflow: hidden;
	}

	.canvas-item-tab-anchor {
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

	.canvas-item-tab {
		display: inline-flex;
		align-items: stretch;
		border-color: var(--md-sys-color-outline);
		opacity: 1;
		transition:
			opacity var(--motion) ease,
			border-color var(--motion) ease,
			box-shadow var(--motion) ease;
	}

	.canvas-item-tab:hover:not(.selected, .error) {
		border-color: var(--md-sys-color-outline-strong);
	}

	.canvas-item-tab.selected {
		border-color: var(--md-sys-color-secondary);
		box-shadow:
			0 0 0 2px color-mix(in oklch, var(--md-sys-color-secondary) 28%, transparent),
			var(--md-sys-elevation-level1);
	}

	.canvas-item-tab.error {
		border-color: var(--md-sys-color-error);
	}

	.canvas-item-tab :global(.ui-btn-icon) {
		inline-size: 34px;
		block-size: 32px;
	}

	.canvas-item-tab :global(.ui-btn-icon:first-child) {
		border-start-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.canvas-item-tab :global(.ui-btn-icon:last-child) {
		border-start-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.canvas-item-tab :global(.tab-btn.active) {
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

	.canvas-item-tab.error :global(.toggle-capture-btn) {
		color: var(--md-sys-color-error);
	}
</style>
