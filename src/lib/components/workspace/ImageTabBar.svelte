<script lang="ts">
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import type { Camera } from '#lib/canvas/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { CanvasImage } from '#lib/workspace/types.ts';
	import CanvasItemTabBar from './CanvasItemTabBar.svelte';
	import type { ImageTabBarActions, ImageTabBarState } from './contracts.ts';

	interface Props {
		images: readonly CanvasImage[];
		camera: Camera;
		state: ImageTabBarState;
		actions: ImageTabBarActions;
	}

	let { images, camera, state: tabState, actions }: Props = $props();

	const focusRegistry = useFocusRegistry();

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
</script>

<CanvasItemTabBar
	kind="image"
	items={images}
	{camera}
	selectedIds={tabState.selectedIds}
	movingItemId={tabState.movingImageId ?? null}
	viewportWidth={tabState.viewportWidth ?? 0}
	viewportHeight={tabState.viewportHeight ?? 0}
	onSelect={actions.onSelect}
	onStartDrag={actions.onStartDrag}
	onMoveDrag={actions.onMoveDrag}
	onFinishDrag={actions.onFinishDrag}
	onToggleMoveMode={actions.onToggleMoveMode}
	onNudge={actions.onNudgeImage}
	onExitMoveMode={actions.onExitMoveMode}
>
	{#snippet itemActions({
		item: image,
		index,
		isSelected,
		isMoving
	}: {
		item: CanvasImage;
		index: number;
		isSelected: boolean;
		isMoving: boolean;
	})}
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
			<Icon name="trash-2" size={14} />
		</button>
	{/snippet}
</CanvasItemTabBar>
