<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import type { CanvasImage, CaptureGroup } from '#lib/workspace/types.ts';

	interface Props {
		captureGroups: readonly CaptureGroup[];
		images: readonly CanvasImage[];
		selectedCaptureSet: ReadonlySet<string>;
		selectedImageSet: ReadonlySet<string>;
		onFocusCapture: (id: string) => void;
		onFocusImage: (id: string) => void;
	}

	let {
		captureGroups,
		images,
		selectedCaptureSet,
		selectedImageSet,
		onFocusCapture,
		onFocusImage
	}: Props = $props();

	function formatSnippet(group: CaptureGroup, index: number): string {
		const raw = group.latex.trim();
		if (raw) {
			return raw.length > 36 ? `${raw.slice(0, 36)}…` : raw;
		}
		if (group.isRecognizing) return 'Recognizing…';
		if (group.ocrError) return 'OCR error';
		return `Capture ${index + 1}`;
	}
</script>

{#if captureGroups.length === 0 && images.length === 0}
	<p class="empty-outline">
		No captures or images yet. Use Capture mode (<kbd>C</kbd>) or paste an image to start.
	</p>
{:else}
	{#if captureGroups.length > 0}
		<section class="outline-section" aria-label="Captures">
			<h2 class="ui-label outline-heading">Captures</h2>
			<ul class="outline-list">
				{#each captureGroups as group, idx (group.id)}
					<li>
						<button
							type="button"
							class={['outline-item', { active: selectedCaptureSet.has(group.id) }]}
							aria-current={selectedCaptureSet.has(group.id) ? 'true' : undefined}
							onclick={() => onFocusCapture(group.id)}
						>
							<Icon name="sigma" size={13} />
							<span class="outline-label">{formatSnippet(group, idx)}</span>
							<Icon name="crosshair" size={12} class="jump-icon" />
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if images.length > 0}
		<section class="outline-section" aria-label="Images">
			<h2 class="ui-label outline-heading">Images</h2>
			<ul class="outline-list">
				{#each images as image, idx (image.id)}
					<li>
						<button
							type="button"
							class={['outline-item', { active: selectedImageSet.has(image.id) }]}
							aria-current={selectedImageSet.has(image.id) ? 'true' : undefined}
							onclick={() => onFocusImage(image.id)}
						>
							<Icon name="image-plus" size={13} />
							<span class="outline-label">
								Image {idx + 1} · {Math.round(image.rect.width)}×{Math.round(image.rect.height)}
							</span>
							<Icon name="crosshair" size={12} class="jump-icon" />
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/if}

<style>
	.outline-section {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1-5);
	}

	.outline-heading {
		margin: 0;
	}

	.outline-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
	}

	.outline-item {
		inline-size: 100%;
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
		border: 1px solid var(--md-sys-color-outline);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-xs);
		text-align: start;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.outline-item:hover {
		background: var(--md-sys-color-primary-container);
		border-color: var(--md-sys-color-outline-strong);
	}

	.outline-item.active {
		border-color: var(--md-sys-color-secondary);
		background: var(--md-sys-color-secondary-container);
		color: var(--md-sys-color-secondary);
	}

	.outline-label {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--font-mono);
	}

	.outline-item :global(.jump-icon) {
		opacity: 0.5;
		flex-shrink: 0;
	}

	.outline-item:hover :global(.jump-icon) {
		opacity: 1;
	}

	.empty-outline {
		margin: 0;
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-variant);
		text-align: center;
		padding: var(--md-sys-space-4) var(--md-sys-space-2);
	}
</style>
