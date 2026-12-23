<script lang="ts">
	import { focusTarget, useFocusRegistry, type FocusTargetId } from '#lib/a11y/focus-registry.ts';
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
	const linkingFromCaptureId = $derived(tabState.linkingFromCaptureId ?? null);
	const eligibleLinkTargets = $derived(tabState.eligibleLinkTargets ?? []);
	const viewportWidth = $derived(tabState.viewportWidth ?? 0);
	const viewportHeight = $derived(tabState.viewportHeight ?? 0);

	const focusRegistry = useFocusRegistry();

	function restoreCaptureButton(groupId: string, targetId: FocusTargetId, preserveActive = false) {
		const target = focusTarget(targetId, groupId);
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
	let handledLinkExitId: string | null = null;

	function exitCaptureMode(
		mode: 'move' | 'link',
		groupId: string,
		callback: (() => unknown) | undefined
	) {
		const targetId: FocusTargetId = mode === 'move' ? 'capture-drag-handle' : 'capture-link-handle';
		if (mode === 'move') {
			handledMoveExitId = groupId;
		} else {
			handledLinkExitId = groupId;
		}
		const result = callback?.();
		if (mode === 'link' && result === false) {
			handledLinkExitId = null;
			return;
		}
		restoreCaptureButton(groupId, targetId, false);
	}

	function handleExitMoveMode(groupId: string) {
		exitCaptureMode('move', groupId, actions.onExitMoveMode);
	}

	function handleCompleteLink(groupId: string, targetId: string) {
		exitCaptureMode('link', groupId, () => actions.onCompleteLink?.(targetId));
	}

	function handleCancelLinkPicker(groupId: string) {
		exitCaptureMode('link', groupId, actions.onCancelLinkPicker);
	}

	let prevMovingId: string | null = null;
	$effect(() => {
		const current = movingCaptureId;
		if (prevMovingId && current === null) {
			if (handledMoveExitId === prevMovingId) {
				handledMoveExitId = null;
			} else {
				restoreCaptureButton(prevMovingId, 'capture-drag-handle', true);
			}
		} else if (current !== null && handledMoveExitId !== null) {
			handledMoveExitId = null;
		}
		prevMovingId = current;
	});

	let prevLinkingId: string | null = null;
	$effect(() => {
		const current = linkingFromCaptureId;
		if (prevLinkingId && current === null) {
			if (handledLinkExitId === prevLinkingId) {
				handledLinkExitId = null;
			} else {
				restoreCaptureButton(prevLinkingId, 'capture-link-handle', true);
			}
		} else if (current !== null && handledLinkExitId !== null) {
			handledLinkExitId = null;
		}
		prevLinkingId = current;
	});

	function formatTargetLabel(target: CaptureGroup): string {
		const idx = groups.findIndex((g) => g.id === target.id);
		const num = idx >= 0 ? idx + 1 : 1;
		const latex = target.latex.trim();
		if (latex) {
			const snippet = latex.length > 24 ? `${latex.slice(0, 24)}…` : latex;
			return `Capture ${num}: ${snippet}`;
		}
		return `Capture ${num}`;
	}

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

	function startLinkHandle(e: PointerEvent, group: CaptureGroup) {
		activeHandleCaptureId = group.id;
		actions.onStartLink(e, group);
	}

	function finishLinkHandle(e: PointerEvent, groupId: string, onlyIfActive = false) {
		if (onlyIfActive && activeHandleCaptureId !== groupId) return;
		if (activeHandleCaptureId === groupId) activeHandleCaptureId = null;
		actions.onFinishLink(e);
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
			const keepMounted =
				group.id === movingCaptureId ||
				group.id === linkingFromCaptureId ||
				group.id === activeHandleCaptureId;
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
			{@const isLinking = linkingFromCaptureId === group.id}
			{@const isOpen = openIds.has(group.id)}
			{@const isZoomed = zoomedCaptureId === group.id}
			{@const isCopied = copiedCaptureId === group.id}
			{@const isSelected = tabState.selectedIds.has(group.id) || isMoving || isLinking}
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
					<button
						type="button"
						class={['ui-btn-icon', 'tab-btn', 'tab-link-handle', { active: isLinking }]}
						{@attach focusRegistry?.attach('capture-link-handle', group.id)}
						onpointerdown={(e) => startLinkHandle(e, group)}
						onpointermove={actions.onMoveLink}
						onpointerup={(e) => finishLinkHandle(e, group.id)}
						onpointercancel={(e) => finishLinkHandle(e, group.id)}
						onlostpointercapture={(e) => finishLinkHandle(e, group.id, true)}
						onclick={() => actions.onToggleLinkPicker?.(group.id)}
						aria-pressed={isLinking}
						aria-label={`Link capture ${index} to another capture`}
						title="Drag or click to link to another capture"
					>
						<Icon name="link-2" size={14} />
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

				{#if isLinking}
					<div
						class="ui-panel inline-panel link-panel"
						role="group"
						aria-label={`Select target capture to link from capture ${index}`}
					>
						<span class="link-panel-title">Link to:</span>
						{#if eligibleLinkTargets.length === 0}
							<span class="link-empty">No other captures available</span>
						{:else}
							<div class="link-target-list">
								{#each eligibleLinkTargets as target (target.id)}
									<button
										type="button"
										class="link-target-btn"
										onclick={() => handleCompleteLink(group.id, target.id)}
									>
										{formatTargetLabel(target)}
									</button>
								{/each}
							</div>
						{/if}
						<button
							type="button"
							class="ui-btn ui-btn-sm inline-done-btn"
							onclick={() => handleCancelLinkPicker(group.id)}
							aria-label={`Cancel linking capture ${index}`}
						>
							Cancel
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

	.tab-link-handle {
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

	.link-panel {
		flex-direction: column;
		align-items: stretch;
		min-inline-size: 11rem;
		max-inline-size: 16rem;
		padding: var(--md-sys-space-1-5);
		gap: var(--md-sys-space-1-5);
	}

	.link-panel-title {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--md-sys-color-on-surface-variant);
	}

	.link-target-list {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
		max-block-size: 9rem;
		overflow-y: auto;
	}

	.link-target-btn {
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		text-align: start;
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-2);
		cursor: pointer;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.link-target-btn:hover {
		background: var(--md-sys-color-tertiary-container);
		border-color: var(--md-sys-color-tertiary);
		color: var(--md-sys-color-tertiary);
	}

	.link-empty {
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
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
