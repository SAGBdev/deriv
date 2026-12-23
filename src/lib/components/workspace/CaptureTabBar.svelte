<script lang="ts">
	import { isFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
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

	let tabsEl = $state<HTMLDivElement | null>(null);

	function findCaptureTabButton(groupId: string, selector: string): HTMLElement | null {
		const scope = tabsEl ?? (typeof document !== 'undefined' ? document : null);
		if (!scope) return null;
		const anchor = scope.querySelector<HTMLElement>(
			`.capture-tab-anchor[data-capture-id="${CSS.escape(groupId)}"]`
		);
		return anchor?.querySelector<HTMLElement>(selector) ?? null;
	}

	function handleExitMoveMode(groupId: string) {
		actions.onExitMoveMode?.();
		void restoreFocusAfterTick([
			() => findCaptureTabButton(groupId, '.tab-drag-handle'),
			'canvas',
			'#workspace-main'
		]);
	}

	function handleCompleteLink(groupId: string, targetId: string) {
		actions.onCompleteLink?.(targetId);
		void restoreFocusAfterTick([
			() => findCaptureTabButton(groupId, '.tab-link-handle'),
			'canvas',
			'#workspace-main'
		]);
	}

	function handleCancelLinkPicker(groupId: string) {
		actions.onCancelLinkPicker?.();
		void restoreFocusAfterTick([
			() => findCaptureTabButton(groupId, '.tab-link-handle'),
			'canvas',
			'#workspace-main'
		]);
	}

	let prevMovingId: string | null = null;
	$effect(() => {
		const current = movingCaptureId;
		if (prevMovingId && current === null) {
			const closedId = prevMovingId;
			void restoreFocusAfterTick([
				() =>
					document.activeElement instanceof HTMLElement &&
					document.activeElement !== document.body &&
					isFocusableElement(document.activeElement)
						? document.activeElement
						: null,
				() => findCaptureTabButton(closedId, '.tab-drag-handle'),
				'canvas',
				'#workspace-main'
			]);
		}
		prevMovingId = current;
	});

	let prevLinkingId: string | null = null;
	$effect(() => {
		const current = linkingFromCaptureId;
		if (prevLinkingId && current === null) {
			const closedId = prevLinkingId;
			void restoreFocusAfterTick([
				() =>
					document.activeElement instanceof HTMLElement &&
					document.activeElement !== document.body &&
					isFocusableElement(document.activeElement)
						? document.activeElement
						: null,
				() => findCaptureTabButton(closedId, '.tab-link-handle'),
				'canvas',
				'#workspace-main'
			]);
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

	const visibleGroups = $derived.by(() => {
		const canCull = viewportWidth > 0 && viewportHeight > 0;
		const items: { group: CaptureGroup; x: number; y: number }[] = [];
		for (const group of groups) {
			const anchor = worldToScreen(
				group.rect.x + group.rect.width / 2,
				group.rect.y + group.rect.height,
				camera
			);
			if (canCull) {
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
			items.push({ group, x: anchor.x, y: anchor.y });
		}
		return items;
	});
</script>

{#if visibleGroups.length > 0}
	<div bind:this={tabsEl} class="capture-tabs">
		{#each visibleGroups as { group, x, y } (group.id)}
			{@const isMoving = movingCaptureId === group.id}
			{@const isLinking = linkingFromCaptureId === group.id}
			{@const isOpen = openIds.has(group.id)}
			{@const isZoomed = zoomedCaptureId === group.id}
			{@const isCopied = copiedCaptureId === group.id}
			<div
				class={['capture-tab-anchor', { active: isMoving || isLinking }]}
				data-capture-id={group.id}
				role="presentation"
				style:transform="translate3d({x}px, {y - 10}px, 0) translate(-50%, -100%)"
				onpointerdown={(e) => {
					e.stopPropagation();
					actions.onSelect(group.id);
				}}
			>
				<div
					class={[
						'capture-tab',
						{
							open: isOpen,
							selected: tabState.selectedIds.has(group.id) || isMoving || isLinking,
							error: Boolean(group.ocrError)
						}
					]}
					role="group"
					aria-label="Capture actions"
				>
					<button
						type="button"
						class={['tab-btn', 'tab-drag-handle', { active: isMoving }]}
						onpointerdown={(e) => actions.onStartDrag(e, group)}
						onpointermove={actions.onMoveDrag}
						onpointerup={actions.onFinishDrag}
						onpointercancel={actions.onFinishDrag}
						onclick={() => actions.onToggleMoveMode?.(group.id)}
						aria-pressed={isMoving}
						aria-label="Move capture"
						title="Drag or click to move with keys"
					>
						<Icon name="grip-vertical" size={14} />
					</button>
					<button
						type="button"
						class={['tab-btn', 'tab-link-handle', { active: isLinking }]}
						onpointerdown={(e) => actions.onStartLink(e, group)}
						onpointermove={actions.onMoveLink}
						onpointerup={actions.onFinishLink}
						onpointercancel={actions.onFinishLink}
						onclick={() => actions.onToggleLinkPicker?.(group.id)}
						aria-pressed={isLinking}
						aria-label="Link to another capture"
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
					<div class="inline-panel move-panel" role="group" aria-label="Move capture controls">
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, 0, -24)}
							aria-label="Move capture up"
							title="Move up (ArrowUp)"
						>
							<Icon name="arrow-up" size={13} />
						</button>
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, 0, 24)}
							aria-label="Move capture down"
							title="Move down (ArrowDown)"
						>
							<Icon name="arrow-down" size={13} />
						</button>
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, -24, 0)}
							aria-label="Move capture left"
							title="Move left (ArrowLeft)"
						>
							<Icon name="arrow-left" size={13} />
						</button>
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => actions.onNudgeCapture?.(group.id, 24, 0)}
							aria-label="Move capture right"
							title="Move right (ArrowRight)"
						>
							<Icon name="arrow-right" size={13} />
						</button>
						<button
							type="button"
							class="inline-done-btn"
							onclick={() => handleExitMoveMode(group.id)}
							aria-label="Finish moving capture"
						>
							Done
						</button>
					</div>
				{/if}

				{#if isLinking}
					<div
						class="inline-panel link-panel"
						role="group"
						aria-label="Select target capture to link"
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
							class="inline-done-btn"
							onclick={() => handleCancelLinkPicker(group.id)}
							aria-label="Cancel linking"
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
		z-index: 27;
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

	.capture-tab-anchor.active {
		z-index: 2;
	}

	.capture-tab {
		display: inline-flex;
		align-items: stretch;
		background: var(--md-sys-color-surface-container-lowest);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-medium);
		box-shadow: var(--md-sys-elevation-level2);
		opacity: 0.68;
		transition:
			opacity var(--motion) ease,
			border-color var(--motion) ease,
			box-shadow var(--motion) ease;
	}

	.capture-tab:hover,
	.capture-tab:focus-within,
	.capture-tab.selected,
	.capture-tab.open,
	.capture-tab.error {
		opacity: 1;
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

	.capture-tab :global(.tab-btn) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 34px;
		block-size: 32px;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		cursor: pointer;
	}

	.capture-tab :global(.tab-btn:first-child) {
		border-start-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.capture-tab :global(.tab-btn:last-child) {
		border-start-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.capture-tab :global(.tab-btn:focus-visible) {
		position: relative;
		z-index: 1;
	}

	.capture-tab :global(.tab-btn + .tab-btn) {
		border-inline-start: 1px solid var(--md-sys-color-outline-variant);
	}

	.capture-tab :global(.tab-btn:hover:not(:disabled)) {
		background: var(--md-sys-state-hover);
		color: var(--md-sys-color-on-surface);
	}

	.tab-btn.active {
		background: var(--md-sys-color-secondary-container);
		color: var(--md-sys-color-secondary);
	}

	.capture-tab :global(.tab-btn:disabled) {
		opacity: 0.38;
		cursor: not-allowed;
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
		background: var(--md-sys-color-surface-container-lowest);
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-medium);
		box-shadow: var(--md-sys-elevation-level2);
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
		border: 1px solid var(--md-sys-color-outline-variant);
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
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 1.625rem;
		block-size: 1.625rem;
		padding: 0;
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface-variant);
		cursor: pointer;
	}

	.inline-btn:hover {
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
	}

	.inline-done-btn {
		border: 1px solid var(--md-sys-color-outline-variant);
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: var(--md-sys-color-surface-container-high);
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: var(--md-sys-space-0-5);
		padding-inline: var(--md-sys-space-2);
		cursor: pointer;
	}

	.inline-done-btn:hover {
		background: var(--md-sys-color-surface);
	}

	.inline-btn:focus-visible,
	.inline-done-btn:focus-visible,
	.link-target-btn:focus-visible {
		outline: 2px solid var(--md-sys-color-primary);
		outline-offset: 1px;
	}

	:global(.blob-spin) {
		animation: blob-spin 0.9s linear infinite;
	}

	@keyframes blob-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.blob-spin) {
			animation: none;
		}
	}
</style>
