<script lang="ts">
	import type { Camera } from '#lib/canvas/types.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import CanvasItemTabBar from './CanvasItemTabBar.svelte';
	import CaptureActionBar from './CaptureActionBar.svelte';
	import type { CaptureTabBarActions, CaptureTabBarState } from './contracts.ts';

	interface Props {
		groups: readonly CaptureGroup[];
		camera: Camera;
		state: CaptureTabBarState;
		actions: CaptureTabBarActions;
	}

	let { groups, camera, state: tabState, actions }: Props = $props();

	const openIds = $derived(tabState.openIds ?? new Set<string>());
	const copiedCaptureId = $derived(tabState.copiedCaptureId ?? null);

	function getTabClasses(group: CaptureGroup): string[] {
		const classes: string[] = [];
		if (openIds.has(group.id)) classes.push('open');
		if (group.ocrError) classes.push('error');
		return classes;
	}
</script>

<CanvasItemTabBar
	kind="capture"
	items={groups}
	{camera}
	selectedIds={tabState.selectedIds}
	movingItemId={tabState.movingCaptureId ?? null}
	viewportWidth={tabState.viewportWidth ?? 0}
	viewportHeight={tabState.viewportHeight ?? 0}
	{getTabClasses}
	onSelect={actions.onSelect}
	onStartDrag={actions.onStartDrag}
	onMoveDrag={actions.onMoveDrag}
	onFinishDrag={actions.onFinishDrag}
	onToggleMoveMode={actions.onToggleMoveMode}
	onNudge={actions.onNudgeCapture}
	onExitMoveMode={actions.onExitMoveMode}
>
	{#snippet itemActions({
		item: group,
		index,
		isSelected
	}: {
		item: CaptureGroup;
		index: number;
		isSelected: boolean;
	})}
		<CaptureActionBar
			mode="tab"
			isRecognizing={group.isRecognizing}
			canCopy={Boolean(group.latex.trim())}
			copied={copiedCaptureId === group.id}
			isOpen={openIds.has(group.id)}
			hasError={Boolean(group.ocrError)}
			captureIndex={index}
			captureId={group.id}
			{isSelected}
			actions={{
				onRerun: () => actions.onRerun(group),
				onCopy: () => actions.onCopy(group),
				onDelete: () => actions.onDelete(group.id),
				onClose: () => actions.onToggleOpen(group.id)
			}}
		/>
	{/snippet}
</CanvasItemTabBar>
