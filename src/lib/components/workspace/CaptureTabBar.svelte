<script lang="ts">
	import { isFocusableElement, restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		groups: CaptureGroup[];
		selectedIds: ReadonlySet<string>;
		camera: Camera;
		movingCaptureId?: string | null;
		linkingFromCaptureId?: string | null;
		eligibleLinkTargets?: CaptureGroup[];
		viewportWidth?: number;
		viewportHeight?: number;
		onSelect: (id: string) => void;
		onStartDrag: (e: PointerEvent, group: CaptureGroup) => void;
		onMoveDrag: (e: PointerEvent) => void;
		onFinishDrag: (e: PointerEvent) => void;
		onStartLink: (e: PointerEvent, group: CaptureGroup) => void;
		onMoveLink: (e: PointerEvent) => void;
		onFinishLink: (e: PointerEvent) => void;
		onToggleMoveMode?: (id: string) => void;
		onNudgeCapture?: (id: string, dx: number, dy: number) => void;
		onExitMoveMode?: () => void;
		onToggleLinkPicker?: (id: string) => void;
		onCompleteLink?: (toId: string) => boolean;
		onCancelLinkPicker?: () => void;
		onRerun: (group: CaptureGroup) => void;
		onCopy: (group: CaptureGroup) => void;
		onToggleZoom: (id: string) => void;
		onDelete: (id: string) => void;
		onToggleOpen: (id: string) => void;
	}

	const OVERLAY_CULL_MARGIN = 120;

	let {
		groups,
		selectedIds,
		camera,
		movingCaptureId = null,
		linkingFromCaptureId = null,
		eligibleLinkTargets = [],
		viewportWidth = 0,
		viewportHeight = 0,
		onSelect,
		onStartDrag,
		onMoveDrag,
		onFinishDrag,
		onStartLink,
		onMoveLink,
		onFinishLink,
		onToggleMoveMode,
		onNudgeCapture,
		onExitMoveMode,
		onToggleLinkPicker,
		onCompleteLink,
		onCancelLinkPicker,
		onRerun,
		onCopy,
		onToggleZoom,
		onDelete,
		onToggleOpen
	}: Props = $props();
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
		onExitMoveMode?.();
		void restoreFocusAfterTick([
			() => findCaptureTabButton(groupId, '.tab-drag-handle'),
			'canvas',
			'#workspace-main'
		]);
	}

	function handleCompleteLink(groupId: string, targetId: string) {
		onCompleteLink?.(targetId);
		void restoreFocusAfterTick([
			() => findCaptureTabButton(groupId, '.tab-link-handle'),
			'canvas',
			'#workspace-main'
		]);
	}

	function handleCancelLinkPicker(groupId: string) {
		onCancelLinkPicker?.();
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
			<div
				class="capture-tab-anchor"
				data-capture-id={group.id}
				role="presentation"
				style:transform="translate3d({x}px, {y - 10}px, 0) translate(-50%, -100%)"
				onpointerdown={(e) => {
					e.stopPropagation();
					onSelect(group.id);
				}}
			>
				<div
					class={[
						'capture-tab',
						{
							open: group.open,
							selected: selectedIds.has(group.id) || isMoving || isLinking,
							error: Boolean(group.ocrError)
						}
					]}
					role="group"
					aria-label="Capture actions"
				>
					<button
						type="button"
						class={['tab-btn', 'tab-drag-handle', { active: isMoving }]}
						onpointerdown={(e) => onStartDrag(e, group)}
						onpointermove={onMoveDrag}
						onpointerup={onFinishDrag}
						onpointercancel={onFinishDrag}
						onclick={() => onToggleMoveMode?.(group.id)}
						aria-pressed={isMoving}
						aria-label="Move capture"
						title="Drag or click to move with keys"
					>
						<Icon name="grip-vertical" size={14} />
					</button>
					<button
						type="button"
						class={['tab-btn', 'tab-link-handle', { active: isLinking }]}
						onpointerdown={(e) => onStartLink(e, group)}
						onpointermove={onMoveLink}
						onpointerup={onFinishLink}
						onpointercancel={onFinishLink}
						onclick={() => onToggleLinkPicker?.(group.id)}
						aria-pressed={isLinking}
						aria-label="Link to another capture"
						title="Drag or click to link to another capture"
					>
						<Icon name="link-2" size={14} />
					</button>
					<button
						type="button"
						class="tab-btn"
						onclick={() => onRerun(group)}
						disabled={group.isRecognizing}
						aria-label="Re-run OCR"
						title="Re-run OCR"
					>
						<Icon name="refresh-cw" size={14} class={group.isRecognizing ? 'blob-spin' : ''} />
					</button>
					<button
						type="button"
						class={['tab-btn', 'copy-capture-btn', { copied: group.copied }]}
						onclick={() => onCopy(group)}
						disabled={group.isRecognizing || !group.latex.trim()}
						aria-label={group.copied ? 'Copied for LLM' : 'Copy for LLM'}
						title={group.copied ? 'Copied!' : 'Copy for LLM'}
					>
						<Icon name={group.copied ? 'check' : 'copy'} size={14} />
					</button>
					<button
						type="button"
						class="tab-btn"
						onclick={() => onToggleZoom(group.id)}
						aria-label={group.zoomed ? 'Exit zoomed view' : 'Zoom formula to modal'}
						title={group.zoomed ? 'Exit zoomed view' : 'Zoom to modal'}
					>
						<Icon name="maximize-2" size={14} />
					</button>
					<button
						type="button"
						class="tab-btn delete-capture-btn"
						onclick={() => onDelete(group.id)}
						aria-label="Delete capture"
						title="Delete capture"
					>
						<Icon name="trash" size={14} />
					</button>
					<button
						type="button"
						class={['tab-btn', 'toggle-capture-btn', { open: group.open }]}
						onclick={() => onToggleOpen(group.id)}
						aria-label={group.open ? 'Close captured formula' : 'Open captured formula'}
						aria-expanded={group.open}
						title={group.open ? 'Collapse' : 'Open captured formula'}
					>
						{#if group.open}
							<Icon name="x" size={14} />
						{:else if group.ocrError}
							<Icon name="alert-circle" size={14} />
						{:else}
							<Icon name="sigma" size={14} />
						{/if}
					</button>
				</div>

				{#if isMoving}
					<div class="inline-panel move-panel" role="group" aria-label="Move capture controls">
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => onNudgeCapture?.(group.id, 0, -24)}
							aria-label="Move capture up"
							title="Move up (ArrowUp)"
						>
							<Icon name="arrow-up" size={13} />
						</button>
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => onNudgeCapture?.(group.id, 0, 24)}
							aria-label="Move capture down"
							title="Move down (ArrowDown)"
						>
							<Icon name="arrow-down" size={13} />
						</button>
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => onNudgeCapture?.(group.id, -24, 0)}
							aria-label="Move capture left"
							title="Move left (ArrowLeft)"
						>
							<Icon name="arrow-left" size={13} />
						</button>
						<button
							type="button"
							class="inline-btn"
							data-move-nudge
							onclick={() => onNudgeCapture?.(group.id, 24, 0)}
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
		gap: var(--space-1);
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
		border-color: var(--color-info);
		box-shadow:
			0 0 0 2px color-mix(in oklch, var(--color-info) 28%, transparent),
			var(--shadow-sm);
	}

	.capture-tab.error {
		border-color: var(--color-danger);
	}

	.tab-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 34px;
		block-size: 32px;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.tab-btn:first-child {
		border-start-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-start-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.tab-btn:last-child {
		border-start-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
		border-end-end-radius: calc(var(--md-sys-shape-corner-medium) - 1px);
	}

	.tab-btn:focus-visible {
		position: relative;
		z-index: 1;
	}

	.tab-btn + .tab-btn {
		border-left: 1px solid var(--color-border-subtle);
	}

	.tab-btn:hover:not(:disabled) {
		background: var(--md-sys-state-hover);
		color: var(--color-fg);
	}

	.tab-btn.active {
		background: var(--color-info-subtle);
		color: var(--color-info);
	}

	.tab-btn:disabled {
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

	.toggle-capture-btn {
		color: var(--color-accent);
	}

	.capture-tab.error .toggle-capture-btn {
		color: var(--color-danger);
	}

	.copy-capture-btn.copied {
		color: var(--color-success);
		background: var(--color-success-subtle);
	}

	.delete-capture-btn:hover:not(:disabled) {
		color: var(--color-danger);
		background: var(--color-danger-subtle);
	}

	.inline-panel {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--md-sys-space-2);
		background: var(--md-sys-color-surface-container-lowest);
		border: 1px solid var(--color-border);
		border-radius: var(--md-sys-shape-corner-medium);
		box-shadow: var(--md-sys-elevation-level2);
		font-size: var(--text-xs);
		color: var(--color-fg);
	}

	.link-panel {
		flex-direction: column;
		align-items: stretch;
		min-inline-size: 11rem;
		max-inline-size: 16rem;
		padding: var(--space-1-5);
		gap: var(--space-1-5);
	}

	.link-panel-title {
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-fg-muted);
	}

	.link-target-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		max-block-size: 9rem;
		overflow-y: auto;
	}

	.link-target-btn {
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-xs);
		background: var(--color-bg);
		color: var(--color-fg);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		text-align: start;
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		cursor: pointer;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.link-target-btn:hover {
		background: var(--color-chain-subtle);
		border-color: var(--color-chain);
		color: var(--color-chain);
	}

	.link-empty {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.inline-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 1.625rem;
		block-size: 1.625rem;
		padding: 0;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-xs);
		background: var(--color-bg);
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.inline-btn:hover {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.inline-done-btn {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xs);
		background: var(--color-bg-muted);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: var(--space-0-5);
		padding-inline: var(--space-2);
		cursor: pointer;
	}

	.inline-done-btn:hover {
		background: var(--color-bg);
	}

	.inline-btn:focus-visible,
	.inline-done-btn:focus-visible,
	.link-target-btn:focus-visible {
		outline: 2px solid var(--color-focus);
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
