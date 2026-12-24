<script lang="ts">
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { activeFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import CaptureActionBar from './CaptureActionBar.svelte';
	import type { CaptureTabBarActions, CaptureTabBarState } from './contracts.ts';

	interface Props {
		groups: CaptureGroup[];
		camera: Camera;
		state: CaptureTabBarState;
		actions: CaptureTabBarActions;
	}

	const OVERLAY_CULL_MARGIN = 120;

	let { groups, camera, state: tabState, actions }: Props = $props();

	const openIds = $derived(tabState.openIds ?? new Set<string>());
	const zoomedCaptureId = $derived(tabState.zoomedCaptureId ?? null);
	const copiedCaptureId = $derived(tabState.copiedCaptureId ?? null);
	const movingCaptureId = $derived(tabState.movingCaptureId ?? null);
	const viewportWidth = $derived(tabState.viewportWidth ?? 0);
	const viewportHeight = $derived(tabState.viewportHeight ?? 0);

	const focusRegistry = useFocusRegistry();

	function restoreMoveHandle(groupId: string, preserveActive = false) {
		const target = focusTarget('capture-drag-handle', groupId);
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

	function handleExitMoveMode(groupId: string) {
		handledMoveExitId = groupId;
		actions.onExitMoveMode?.();
		restoreMoveHandle(groupId, false);
	}

	let prevMovingId: string | null = null;
	$effect(() => {
		const current = movingCaptureId;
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

	let activeHandleCaptureId = $state<string | null>(null);

	function startDragHandle(e: PointerEvent, group: CaptureGroup) {
		activeHandleCaptureId = group.id;
		actions.onStartDrag(e, group);
	}

	function finishDragHandle(e: PointerEvent, groupId: string, onlyIfActive = false) {
		if (onlyIfActive && activeHandleCaptureId !== groupId) return;
		if (activeHandleCaptureId === groupId) activeHandleCaptureId = null;
		actions.onFinishDrag(e);
	}

	const visibleGroups = $derived.by(() => {
		const canCull = viewportWidth > 0 && viewportHeight > 0;
		const items: { group: CaptureGroup; index: number; x: number; y: number }[] = [];
		for (let i = 0; i < groups.length; i++) {
			const group = groups[i];
			const anchor = worldToScreen(
				group.rect.x + group.rect.width / 2,
				group.rect.y + group.rect.height,
				camera
			);
			const keepMounted = group.id === movingCaptureId || group.id === activeHandleCaptureId;
			if (canCull && !keepMounted) {
				const screenLeft = (group.rect.x - camera.x) * camera.zoom;
				const screenTop = (group.rect.y - camera.y) * camera.zoom;
				const screenRight = screenLeft + group.rect.width * camera.zoom;
				const screenBottom = screenTop + group.rect.height * camera.zoom;
				if (
					screenRight < -OVERLAY_CULL_MARGIN ||
					screenLeft > viewportWidth + OVERLAY_CULL_MARGIN ||
					screenBottom < -OVERLAY_CULL_MARGIN ||
					screenTop > viewportHeight + OVERLAY_CULL_MARGIN
				) {
					continue;
				}
			}
			items.push({ group, index: i + 1, x: anchor.x, y: anchor.y });
		}
		return items;
	});
</script>

{#if visibleGroups.length > 0}
	<div class="capture-tabs">
		{#each visibleGroups as { group, index, x, y } (group.id)}
			{@const isMoving = movingCaptureId === group.id}
			{@const isOpen = openIds.has(group.id)}
			{@const isZoomed = zoomedCaptureId === group.id}
			{@const isCopied = copiedCaptureId === group.id}
			{@const isSelected = tabState.selectedIds.has(group.id) || isMoving}
			<div
				class="capture-tab-anchor"
				data-capture-id={group.id}
				role="presentation"
				style:transform="translate3d({x}px, {y - 10}px, 0) translate(-50%, -100%)"
				onpointerdown={(e) => e.stopPropagation()}
				onclick={() => actions.onSelect(group.id)}
			>
				<div
					class={[
						'ui-panel',
						'ui-btn-group',
						'capture-tab',
						{
							open: isOpen,
							selected: isSelected,
							error: Boolean(group.ocrError)
						}
					]}
					role="group"
					aria-label={`Capture ${index} actions`}
				>
					<button
						type="button"
						class={['ui-btn-icon', 'tab-btn', 'tab-drag-handle', { active: isMoving }]}
						{@attach focusRegistry?.attach('capture-drag-handle', group.id)}
						onpointerdown={(e) => startDragHandle(e, group)}
						onpointermove={actions.onMoveDrag}
						onpointerup={(e) => finishDragHandle(e, group.id)}
						onpointercancel={(e) => finishDragHandle(e, group.id)}
						onlostpointercapture={(e) => finishDragHandle(e, group.id, true)}
						onclick={() => actions.onToggleMoveMode?.(group.id)}
						aria-pressed={isMoving}
						aria-label={`Move capture ${index}`}
						title="Drag or click to move with keys"
					>
						<Icon name="grip-vertical" size={14} />
					</button>
					<CaptureActionBar
						mode="tab"
						isRecognizing={group.isRecognizing}
						canCopy={Boolean(group.latex.trim())}
						copied={isCopied}
						{isOpen}
						{isZoomed}
						hasError={Boolean(group.ocrError)}
						captureIndex={index}
						captureId={group.id}
						{isSelected}
						actions={{
							onRerun: () => actions.onRerun(group),
							onCopy: () => actions.onCopy(group),
							onToggleZoom: () => actions.onToggleZoom(group.id),
							onDelete: () => actions.onDelete(group.id),
							onClose: () => actions.onToggleOpen(group.id)
						}}
					/>
				</div>

				{#if isMoving}
					<div
						class="ui-panel inline-panel move-panel"
						role="group"
						aria-label={`Move capture ${index} controls`}
					>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, 0, -24)}
							aria-label={`Move capture ${index} up`}
							title="Move up (ArrowUp)"
						>
							<Icon name="arrow-up" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, 0, 24)}
							aria-label={`Move capture ${index} down`}
							title="Move down (ArrowDown)"
						>
							<Icon name="arrow-down" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, -24, 0)}
							aria-label={`Move capture ${index} left`}
							title="Move left (ArrowLeft)"
						>
							<Icon name="arrow-left" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn-icon inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, 24, 0)}
							aria-label={`Move capture ${index} right`}
							title="Move right (ArrowRight)"
						>
							<Icon name="arrow-right" size={13} />
						</button>
						<button
							type="button"
							class="ui-btn ui-btn-sm inline-done-btn"
							onclick={() => handleExitMoveMode(group.id)}
							aria-label={`Done moving capture ${index}`}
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
	.capture-tabs {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: var(--z-stage-tab);
		overflow: hidden;
	}

	.capture-tab-anchor {
		position: absolute;
		left: 0;
		top: 0;
		pointer-events: auto;
		will-change: transform;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--md-sys-space-1);
	}

	.capture-tab {
		display: inline-flex;
		align-items: stretch;
		border-color: var(--md-sys-color-outline);
		opacity: 1;
		transition:
			opacity var(--motion) ease,
			border-color var(--motion) ease,
			box-shadow var(--motion) ease;
	}

	.capture-tab:hover:not(.selected, .error) {
		border-color: var(--md-sys-color-outline-strong);
	}

	.capture-tab.selected {
		border-color: var(--md-sys-color-secondary);
		box-shadow:
			0 0 0 2px color-mix(in oklch, var(--md-sys-color-secondary) 28%, transparent),
			var(--md-sys-elevation-level1);
	}

	.capture-tab.error {
		border-color: var(--md-sys-color-error);
	}

	.capture-tab :global(.ui-btn-icon) {
		inline-size: 34px;
		block-size: 32px;
	}

	.capture-tab :global(.ui-btn-icon:first-child) {
		border-start-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.capture-tab :global(.ui-btn-icon:last-child) {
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

	.capture-tab.error :global(.toggle-capture-btn) {
		color: var(--md-sys-color-error);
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
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface-container-high);
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
	}

	.inline-done-btn:hover {
		background: var(--md-sys-color-surface);
	}
</style>
