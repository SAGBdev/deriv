<script lang="ts">
	import { worldToScreen } from '#lib/canvas/camera.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		groups: CaptureGroup[];
		selectedIds: ReadonlySet<string>;
		camera: Camera;
		viewportWidth?: number;
		viewportHeight?: number;
		onSelect: (id: string) => void;
		onStartDrag: (e: PointerEvent, group: CaptureGroup) => void;
		onMoveDrag: (e: PointerEvent) => void;
		onFinishDrag: (e: PointerEvent) => void;
		onStartLink: (e: PointerEvent, group: CaptureGroup) => void;
		onMoveLink: (e: PointerEvent) => void;
		onFinishLink: (e: PointerEvent) => void;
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
		viewportWidth = 0,
		viewportHeight = 0,
		onSelect,
		onStartDrag,
		onMoveDrag,
		onFinishDrag,
		onStartLink,
		onMoveLink,
		onFinishLink,
		onRerun,
		onCopy,
		onToggleZoom,
		onDelete,
		onToggleOpen
	}: Props = $props();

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
	<div class="capture-tabs">
		{#each visibleGroups as { group, x, y } (group.id)}
			<div
				class={[
					'capture-tab',
					{
						open: group.open,
						selected: selectedIds.has(group.id),
						error: Boolean(group.ocrError)
					}
				]}
				style:transform="translate3d({x}px, {y - 10}px, 0) translate(-50%, -100%)"
				role="group"
				aria-label="Capture actions"
				onpointerdown={(e) => {
					e.stopPropagation();
					onSelect(group.id);
				}}
			>
				<button
					type="button"
					class="tab-btn tab-drag-handle"
					onpointerdown={(e) => onStartDrag(e, group)}
					onpointermove={onMoveDrag}
					onpointerup={onFinishDrag}
					onpointercancel={onFinishDrag}
					aria-label="Move capture"
					title="Drag to move"
				>
					<Icon name="grip-vertical" size={14} />
				</button>
				<button
					type="button"
					class="tab-btn tab-link-handle"
					onpointerdown={(e) => onStartLink(e, group)}
					onpointermove={onMoveLink}
					onpointerup={onFinishLink}
					onpointercancel={onFinishLink}
					aria-label="Link to another capture"
					title="Drag to link to another capture"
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

	.capture-tab {
		position: absolute;
		left: 0;
		top: 0;
		pointer-events: auto;
		will-change: transform;
		display: inline-flex;
		align-items: stretch;
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: var(--shadow-popover);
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
		width: 32px;
		height: 28px;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.tab-btn:first-child {
		border-start-start-radius: calc(var(--radius-md) - 1px);
		border-end-start-radius: calc(var(--radius-md) - 1px);
	}

	.tab-btn:last-child {
		border-start-end-radius: calc(var(--radius-md) - 1px);
		border-end-end-radius: calc(var(--radius-md) - 1px);
	}

	.tab-btn:focus-visible {
		position: relative;
		z-index: 1;
	}

	.tab-btn + .tab-btn {
		border-left: 1px solid var(--color-border-subtle);
	}

	.tab-btn:hover:not(:disabled) {
		background: var(--color-bg-muted);
		color: var(--color-fg);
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
