<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';

	interface Props {
		onStartWrite: () => void;
		onImportImage: () => void;
		onOpenSettings: () => void;
	}

	let { onStartWrite, onImportImage, onOpenSettings }: Props = $props();
</script>

<div class="empty-prompt" aria-label="Getting started">
	<div class="empty-card">
		<div class="empty-mark" aria-hidden="true">
			<Icon name="sigma" size={20} />
		</div>
		<h1 class="empty-title">Write math. Capture LaTeX.</h1>
		<p class="empty-desc">
			Sketch directly on the canvas or paste a screenshot, then drag a capture box to turn it into
			editable KaTeX.
		</p>
		<div class="empty-actions">
			<button type="button" class="empty-btn primary" onclick={onStartWrite}>
				<Icon name="write" size={14} />
				<span>Start writing</span>
			</button>
			<button type="button" class="empty-btn" onclick={onImportImage}>
				<Icon name="image-plus" size={14} />
				<span>Import image</span>
			</button>
			<button type="button" class="empty-btn" onclick={onOpenSettings}>
				<Icon name="sliders" size={14} />
				<span>OCR model</span>
			</button>
		</div>
	</div>
</div>

<style>
	.empty-prompt {
		position: absolute;
		inset: 0;
		z-index: 8;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: var(--space-4);
		pointer-events: none;
	}

	.empty-card {
		pointer-events: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: var(--space-2-5);
		max-inline-size: 26rem;
		padding-block: var(--space-4);
		padding-inline: var(--space-4);
		border-radius: var(--radius-sheet);
		border: 1px solid var(--color-border-subtle);
		background: color-mix(in oklch, var(--color-bg-subtle) 86%, transparent);
		backdrop-filter: blur(8px);
		box-shadow: var(--shadow-popover);
	}

	.empty-mark {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border-subtle);
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.empty-title {
		margin: 0;
		font-size: clamp(1.0625rem, 1rem + 0.3vw, 1.25rem);
		font-weight: 600;
		line-height: var(--leading-tight);
		letter-spacing: -0.02em;
		text-wrap: balance;
		color: var(--color-fg);
	}

	.empty-desc {
		margin: 0;
		font-size: var(--text-sm);
		line-height: var(--leading-normal);
		color: var(--color-fg-muted);
		text-wrap: pretty;
		max-inline-size: 36ch;
	}

	.empty-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-1-5);
		margin-block-start: var(--space-1);
	}

	.empty-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-3);
		border-radius: var(--radius-sm);
		border: 1px solid var(--color-border);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			transform var(--motion) ease;
	}

	.empty-btn:hover {
		background: var(--color-accent-subtle);
		border-color: var(--color-border-strong);
	}

	.empty-btn:active {
		transform: scale(0.98);
	}

	.empty-btn.primary {
		border-color: transparent;
		background: var(--color-accent);
		color: var(--color-accent-fg);
	}

	.empty-btn.primary:hover {
		opacity: 0.9;
	}

	.empty-btn:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
</style>
