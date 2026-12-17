<script lang="ts">
	import { resolve } from '$app/paths';
	import { CANVAS_DEMO_KATEX_HTML } from 'virtual:landing-katex';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
</script>

<section class="tile simple-tile" aria-labelledby="simple-preview-heading">
	<div class="tile-head">
		<div>
			<h2 id="simple-preview-heading" class="tile-heading">Simplified mobile mode</h2>
			<p class="tile-sub">Snap, optional crop, copy <code>$$…$$</code></p>
		</div>
		<a class="try-link" href={resolve('/simple')}>
			<span>Open</span>
			<Icon name="arrow-right" size={13} />
		</a>
	</div>

	<div class="phone-frame" aria-label="Simplified Mode mobile conversation preview">
		<div class="user-bubble">
			<span class="crop-badge">
				<Icon name="crop" size={11} />
				<span>Photo · optional crop</span>
			</span>
		</div>

		<div class="model-bubble">
			<div class="bubble-meta">
				<span>Pix2Text MFR 1.5</span>
				<span class="mono">120 ms</span>
			</div>
			<div class="bubble-math">
				<ScrollableMath label="Simplified Mode rendered formula preview">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- prerendered at build time via virtual:landing-katex -->
					{@html CANVAS_DEMO_KATEX_HTML.integral}
				</ScrollableMath>
			</div>
			<div class="bubble-actions" aria-hidden="true">
				<span class="pill primary">
					<Icon name="copy" size={11} />
					<span>Copy $$…$$</span>
				</span>
				<span class="pill">Copy raw</span>
				<span class="pill">Edit</span>
			</div>
		</div>
	</div>

	<div class="simple-foot">
		<span>Ephemeral · in-memory</span>
		<span class="mono">Installable PWA</span>
	</div>
</section>

<style>
	.simple-tile {
		box-sizing: border-box;
		min-inline-size: 0;
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--space-4);
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.tile-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.tile-sub {
		margin: var(--space-0-5) 0 0;
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.try-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.try-link:hover {
		background: var(--color-bg-muted);
		border-color: var(--color-border-strong);
	}

	.phone-frame {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-2-5);
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border-subtle);
		background: var(--color-bg);
	}

	.user-bubble {
		display: flex;
		justify-content: flex-end;
	}

	.crop-badge {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		border-radius: var(--radius-md);
		border: 1px solid color-mix(in oklch, var(--color-info) 40%, var(--color-border));
		background: var(--color-info-subtle);
		color: var(--color-info);
		font-size: var(--text-xs);
		font-weight: 500;
	}

	.model-bubble {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-2-5);
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-subtle);
	}

	.bubble-meta {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
		font-weight: 500;
	}

	.bubble-math {
		font-size: 0.85rem;
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		border-radius: var(--radius-sm);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
	}

	.bubble-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
	}

	.pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-block: var(--space-0-5);
		padding-inline: var(--space-2);
		border-radius: var(--radius-xs);
		border: 1px solid var(--color-border);
		background: var(--color-bg);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 500;
	}

	.pill.primary {
		background: var(--color-accent);
		border-color: var(--color-accent);
		color: var(--color-accent-fg);
	}

	.simple-foot {
		margin-block-start: auto;
		padding-block-start: var(--space-2);
		border-block-start: 1px solid var(--color-border-subtle);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.mono {
		font-family: var(--font-mono);
	}
</style>
