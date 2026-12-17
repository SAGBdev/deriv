<script lang="ts">
	import 'katex/dist/katex.min.css';
	import { announcePolite } from '#lib/a11y/announcer.svelte.ts';
	import { CANVAS_DEMO_KATEX_HTML } from 'virtual:landing-katex';
	import { CANVAS_DEMO_LATEX, type CanvasDemoExampleId } from './landing-math.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	interface MathExample {
		id: CanvasDemoExampleId;
		label: string;
		latex: string;
		latency: string;
		svgLabel: string;
		viewBox: string;
		paths: readonly string[];
	}

	const EXAMPLES: readonly MathExample[] = [
		{
			id: 'integral',
			label: 'Integral',
			latex: CANVAS_DEMO_LATEX.integral,
			latency: '118 ms',
			svgLabel: 'Handwritten definite integral from 0 to 1 of x squared dx equals one third',
			viewBox: '0 0 250 100',
			paths: [
				'M 38 22 C 30 18, 28 28, 27 48 C 26 68, 24 80, 16 76',
				'M 42 18 L 46 14 L 45 28',
				'M 34 74 C 30 74, 29 84, 34 86 C 39 87, 41 78, 34 74',
				'M 56 46 L 72 64',
				'M 72 46 L 56 64',
				'M 78 36 C 82 31, 90 34, 86 42 L 77 49 L 89 49',
				'M 114 48 C 102 47, 98 63, 108 64 C 115 65, 117 53, 117 34 L 117 64',
				'M 126 46 L 140 64',
				'M 140 46 L 126 64',
				'M 158 50 L 180 50',
				'M 158 59 L 180 59',
				'M 204 28 L 210 23 L 210 42',
				'M 196 52 L 226 52',
				'M 202 64 C 209 59, 219 64, 213 71 C 221 73, 218 84, 203 82'
			]
		},
		{
			id: 'quadratic',
			label: 'Quadratic',
			latex: CANVAS_DEMO_LATEX.quadratic,
			latency: '134 ms',
			svgLabel:
				'Handwritten quadratic formula: x equals minus b plus or minus square root of b squared minus 4ac over 2a',
			viewBox: '0 0 280 100',
			paths: [
				'M 16 46 L 31 62',
				'M 31 46 L 16 62',
				'M 42 50 L 60 50',
				'M 42 58 L 60 58',
				'M 74 54 L 266 54',
				'M 80 35 L 91 35',
				'M 99 18 L 98 42',
				'M 98 33 C 109 27, 114 40, 99 41',
				'M 122 33 L 134 33',
				'M 128 27 L 128 39',
				'M 122 43 L 134 43',
				'M 142 36 L 147 44 L 155 20 L 260 20',
				'M 161 25 L 160 42 C 169 36, 172 43, 161 42',
				'M 174 26 L 180 25 L 175 31 L 181 31',
				'M 188 36 L 198 36',
				'M 210 27 L 204 37 L 216 37',
				'M 213 27 L 213 43',
				'M 232 33 C 222 32, 221 43, 231 43 C 235 43, 236 36, 236 33 L 237 43',
				'M 254 34 C 245 32, 244 43, 254 42',
				'M 152 68 C 157 62, 166 66, 160 75 L 151 83 L 166 83',
				'M 179 72 C 169 71, 168 83, 178 83 C 183 83, 184 75, 184 72 L 185 83'
			]
		},
		{
			id: 'derivative',
			label: 'Chain rule',
			latex: CANVAS_DEMO_LATEX.derivative,
			latency: '142 ms',
			svgLabel:
				'Handwritten chain rule derivative of sine of x squared equals 2x cosine of x squared',
			viewBox: '0 0 320 100',
			paths: [
				'M 22 26 C 12 25, 12 40, 21 40 C 25 40, 25 28, 25 16 L 25 40',
				'M 10 49 L 40 49',
				'M 19 63 C 11 62, 11 77, 19 77 C 22 77, 23 65, 23 55 L 23 77',
				'M 29 63 L 39 77',
				'M 39 63 L 29 77',
				'M 58 47 C 50 44, 50 52, 57 54 C 63 57, 56 63, 49 60',
				'M 66 47 L 66 61',
				'M 66 40 L 67 41',
				'M 74 61 L 74 48 C 79 45, 85 47, 85 61',
				'M 95 39 C 90 48, 90 60, 95 68',
				'M 101 47 L 113 61',
				'M 113 47 L 101 61',
				'M 117 38 C 121 34, 126 37, 122 42 L 116 47 L 126 47',
				'M 131 39 C 136 48, 136 60, 131 68',
				'M 146 50 L 160 50',
				'M 146 58 L 160 58',
				'M 170 46 C 175 40, 183 43, 177 51 L 170 61 L 183 61',
				'M 189 48 L 201 61',
				'M 201 48 L 189 61',
				'M 218 48 C 209 47, 208 61, 218 61',
				'M 229 48 C 222 48, 222 61, 229 61 C 236 61, 236 48, 229 48',
				'M 248 48 C 241 46, 241 53, 247 55 C 253 57, 247 63, 240 60',
				'M 260 39 C 255 48, 255 60, 260 68',
				'M 266 47 L 278 61',
				'M 278 47 L 266 61',
				'M 282 38 C 286 34, 291 37, 287 42 L 281 47 L 291 47',
				'M 296 39 C 301 48, 301 60, 296 68'
			]
		}
	];

	let activeIndex = $state(0);
	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	const current = $derived(EXAMPLES[activeIndex]);
	const renderedKatex = $derived(CANVAS_DEMO_KATEX_HTML[current.id]);

	function handleTabKeydown(e: KeyboardEvent, index: number): void {
		handleRovingKeydown(e, {
			currentIndex: index,
			count: EXAMPLES.length,
			orientation: 'horizontal',
			onSelect: (next) => {
				activeIndex = next;
				copied = false;
			},
			focusItem: (next) => {
				const tabEl = document.getElementById(`demo-tab-${EXAMPLES[next].id}`);
				tabEl?.focus();
			}
		});
	}

	async function copyLatex(): Promise<void> {
		try {
			await navigator.clipboard.writeText(`$$\n${current.latex}\n$$`);
			copied = true;
			announcePolite(`Copied ${current.label} LaTeX to clipboard.`);
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
			}, 1600);
		} catch {
			copied = false;
		}
	}
</script>

<section class="demo-tile" aria-labelledby="capture-demo-heading">
	<div class="tile-head">
		<div class="tile-title-group">
			<span class="step-index">01</span>
			<span class="mode-pill">
				<Icon name="capture" size={13} />
				<span>Capture</span>
				<kbd>C</kbd>
			</span>
			<h2 id="capture-demo-heading" class="tile-heading">
				Write naturally, box a region, get editable KaTeX in place
			</h2>
		</div>

		<div class="tablist" role="tablist" aria-label="Sample handwritten expressions">
			{#each EXAMPLES as example, index (example.id)}
				<button
					id={`demo-tab-${example.id}`}
					type="button"
					role="tab"
					class={['tab-btn', { active: activeIndex === index }]}
					aria-selected={activeIndex === index}
					aria-controls={`demo-panel-${example.id}`}
					tabindex={activeIndex === index ? 0 : -1}
					onclick={() => {
						activeIndex = index;
						copied = false;
					}}
					onkeydown={(e) => handleTabKeydown(e, index)}
				>
					{example.label}
				</button>
			{/each}
		</div>
	</div>

	<div
		id={`demo-panel-${current.id}`}
		role="tabpanel"
		aria-labelledby={`demo-tab-${current.id}`}
		class="live-canvas-scene"
	>
		<div class="scene-flow">
			<div class="capture-group-wrap">
				<div class="capture-box">
					<span class="capture-badge" aria-hidden="true">Capture group · snaps to ink</span>
					<svg
						class="handwriting"
						viewBox={current.viewBox}
						fill="none"
						role="img"
						aria-label={current.svgLabel}
					>
						{#each current.paths as d (d)}
							<path
								{d}
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						{/each}
					</svg>
				</div>

				<div class="capture-tab-bar" aria-hidden="true">
					<span class="tab-chip">
						<span class="cached-dot"></span>
						<span>ONNX Worker · {current.latency}</span>
					</span>
					<span class="tab-icons">
						<Icon name="refresh-cw" size={12} />
						<Icon name="copy" size={12} />
						<Icon name="maximize-2" size={12} />
					</span>
				</div>
			</div>

			<div class="flow-connector" aria-hidden="true">
				<svg class="connector-svg" viewBox="0 0 64 24" fill="none">
					<path
						d="M2 12 C 20 12, 38 12, 56 12"
						stroke="currentColor"
						stroke-width="1.75"
						stroke-dasharray="4 4"
						stroke-linecap="round"
					/>
					<path d="M51 7 L59 12 L51 17" fill="currentColor" />
				</svg>
				<span class="connector-tag">OCR</span>
			</div>

			<div class="popover-card">
				<div class="popover-bar">
					<span class="popover-label">
						<Icon name="sigma" size={12} />
						<span>KaTeX preview</span>
					</span>
					<span class="popover-meta">Editable inline</span>
				</div>

				<ScrollableMath class="katex-preview" label="Rendered KaTeX preview">
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html renderedKatex}
				</ScrollableMath>

				<div class="latex-bar">
					<code class="latex-code">{current.latex}</code>
					<button
						type="button"
						class={['copy-btn', { copied }]}
						onclick={() => void copyLatex()}
						aria-label={copied ? 'LaTeX copied' : 'Copy LaTeX'}
					>
						<Icon name={copied ? 'check' : 'copy'} size={13} />
						<span>{copied ? 'Copied' : 'Copy'}</span>
					</button>
				</div>
			</div>
		</div>
	</div>
</section>

<style>
	.demo-tile {
		box-sizing: border-box;
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3-5);
		padding: calc(var(--space-4) * 1.15);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-lg);
	}

	.tile-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2-5);
	}

	.tile-title-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-inline-size: 0;
	}

	.step-index {
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-fg-subtle);
	}

	.mode-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: var(--color-info-subtle);
		color: var(--color-info);
		font-size: var(--text-xs);
		font-weight: 560;
		border: 1px solid color-mix(in oklch, var(--color-info) 26%, transparent);
	}

	.mode-pill kbd {
		background: var(--color-bg-subtle);
		border-color: color-mix(in oklch, var(--color-info) 28%, transparent);
		color: var(--color-info);
		font-size: var(--text-xs);
		padding: 0 var(--space-1);
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.tablist {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--space-0-5);
		padding: var(--space-0-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.tab-btn {
		min-block-size: 1.75rem;
		padding-inline: var(--space-2-5);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.tab-btn:hover {
		color: var(--color-fg);
	}

	.tab-btn.active {
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		border-color: var(--color-border-subtle);
	}

	/* Live workspace canvas scene */
	.live-canvas-scene {
		flex: 1 1 auto;
		min-inline-size: 0;
		padding: clamp(1.25rem, 2.5vw, 2.25rem);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1.25rem 1.25rem;
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
	}

	.scene-flow {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-4);
		align-items: center;
	}

	.capture-group-wrap {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--space-2);
	}

	/* Authentic rounded cyan dashed capture group matching renderer.ts (--radius-lg) */
	.capture-box {
		position: relative;
		min-block-size: 10.5rem;
		padding: calc(var(--space-4) * 1.35) var(--space-4) var(--space-4);
		display: flex;
		align-items: center;
		justify-content: center;
		border: 2px dashed var(--color-info);
		border-radius: var(--radius-lg);
		background: var(--color-selection-fill);
	}

	.capture-badge {
		position: absolute;
		inset-block-start: var(--space-2);
		inset-inline-start: var(--space-2-5);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-pill);
		background: color-mix(in oklab, var(--color-bg-subtle) 88%, transparent);
		border: 1px solid color-mix(in oklch, var(--color-info) 24%, transparent);
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--color-info);
	}

	.handwriting {
		inline-size: 100%;
		max-inline-size: 20rem;
		block-size: auto;
		color: var(--color-fg);
	}

	.capture-tab-bar {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		gap: var(--space-3);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-pill);
		box-shadow: var(--shadow-sheet);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.tab-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
	}

	.cached-dot {
		inline-size: 0.4375rem;
		block-size: 0.4375rem;
		border-radius: var(--radius-pill);
		background: var(--color-success);
	}

	.tab-icons {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		padding-inline-start: var(--space-2);
		border-inline-start: 1px solid var(--color-border-subtle);
		color: var(--color-fg-subtle);
	}

	.flow-connector {
		display: none;
		flex-direction: column;
		align-items: center;
		gap: var(--space-1);
		color: var(--color-info);
	}

	.connector-svg {
		inline-size: 3.5rem;
		block-size: 1.5rem;
	}

	.connector-tag {
		font-family: var(--font-mono);
		font-size: 0.6875rem;
		color: var(--color-fg-subtle);
	}

	/* Floating CapturePopover-style result card */
	.popover-card {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-popover);
	}

	.popover-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		font-size: var(--text-xs);
	}

	.popover-label {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		font-weight: 600;
		color: var(--color-fg);
	}

	.popover-meta {
		font-family: var(--font-mono);
		color: var(--color-fg-subtle);
	}

	.popover-card :global(.katex-preview) {
		min-block-size: 6rem;
		display: flex;
		align-items: center;
		justify-content: center;
		padding-inline: var(--space-3);
		padding-block: var(--space-2);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		font-size: 1.15rem;
	}

	.popover-card :global(.katex-preview .katex-display) {
		margin: 0;
	}

	.latex-bar {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding-inline: var(--space-2-5) var(--space-1-5);
		padding-block: var(--space-1-5);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		min-inline-size: 0;
	}

	.latex-code {
		flex: 1 1 auto;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
	}

	.copy-btn {
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-block-size: 1.75rem;
		padding-inline: var(--space-2-5);
		border: 1px solid var(--color-accent);
		border-radius: var(--radius-xs);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
		transition: opacity var(--motion) ease;
	}

	.copy-btn:hover {
		opacity: 0.9;
	}

	.copy-btn.copied {
		background: var(--color-success-subtle);
		border-color: color-mix(in oklch, var(--color-success) 45%, transparent);
		color: var(--color-success);
	}

	@media (min-width: 56rem) {
		.scene-flow {
			grid-template-columns: minmax(0, 1.15fr) auto minmax(0, 1fr);
			gap: var(--space-4);
		}

		.flow-connector {
			display: flex;
		}
	}
</style>
