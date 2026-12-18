<script lang="ts">
	import { resolve } from '$app/paths';
	import { CANVAS_DEMO_KATEX_HTML } from 'virtual:landing-katex';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
</script>

<section class="tile simple-tile" aria-labelledby="simple-preview-heading">
	<div class="simple-copy">
		<div class="tile-title-group">
			<span class="step-index">04</span>
			<span class="simple-pill">
				<Icon name="message-square" size={12} />
				<span>Simplified mode</span>
			</span>
		</div>

		<h2 id="simple-preview-heading" class="tile-heading">
			Snap a formula on your phone, copy <code>$$…$$</code> in one tap
		</h2>

		<p class="tile-sub">
			Built for quick captures away from a desk—snap or crop a photo, check the KaTeX result, and
			copy clean LaTeX with zero canvas overhead.
		</p>

		<div class="simple-actions">
			<a class="try-link" href={resolve('/simple')}>
				<span>Open</span>
				<Icon name="arrow-right" size={13} />
			</a>
			<span class="mono-meta">Ephemeral · Installable PWA</span>
		</div>
	</div>

	<figure class="phone-bezel" aria-label="Simplified Mode mobile conversation preview">
		<div class="phone-notch" aria-hidden="true"></div>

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
	</figure>
</section>

<style>
	.simple-tile {
		box-sizing: border-box;
		min-inline-size: 0;
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-lg);
		padding: calc(var(--space-4) * 1.1) calc(var(--space-4) * 1.1) 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
		align-items: end;
		overflow: hidden;
	}

	.simple-copy {
		display: flex;
		flex-direction: column;
		gap: var(--space-2-5);
		padding-block-end: calc(var(--space-4) * 1.1);
	}

	.tile-title-group {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	.step-index {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-fg-subtle);
	}

	.simple-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: var(--color-bg-muted);
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 560;
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
		text-wrap: balance;
	}

	.tile-heading code {
		font-family: var(--font-mono);
		font-size: 0.9em;
	}

	.tile-sub {
		margin: 0;
		font-size: var(--text-sm);
		line-height: 1.5;
		color: var(--color-fg-muted);
		text-wrap: pretty;
	}

	.simple-actions {
		margin-block-start: var(--space-1);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
	}

	.try-link {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-3);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 560;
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

	.mono-meta {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.phone-bezel {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2-5);
		padding: var(--space-3) var(--space-3) var(--space-4);
		border-start-start-radius: var(--radius-sheet);
		border-start-end-radius: var(--radius-sheet);
		border: 1px solid var(--color-border);
		border-block-end: none;
		background: var(--color-bg);
		box-shadow: var(--shadow-sheet);
	}

	.phone-notch {
		inline-size: 2.75rem;
		block-size: 0.25rem;
		border-radius: var(--radius-pill);
		background: var(--color-border);
		margin-inline: auto;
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
		border: 1px solid color-mix(in oklch, var(--color-info) 36%, var(--color-border));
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
		border: 1px solid var(--color-border-subtle);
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
		box-sizing: border-box;
		min-block-size: 4.25rem;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.85rem;
		padding-block: var(--space-1-5);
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
		border-radius: var(--radius-pill);
		border: 1px solid var(--color-border-subtle);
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

	.mono {
		font-family: var(--font-mono);
	}

	@media (min-width: 44rem) {
		.simple-tile {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
			gap: var(--space-4);
		}
	}
</style>
