<script lang="ts">
	import 'katex/dist/katex.min.css';
	import { CANVAS_DEMO_KATEX_HTML } from 'virtual:landing-katex';
	import { CANVAS_DEMO_LATEX, type CanvasDemoExampleId } from './landing-math.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import ScrollableMath from '#lib/components/ui/ScrollableMath.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';

	interface MathExample {
		id: CanvasDemoExampleId;
		label: string;
		latex: string;
		svgLabel: string;
		viewBox: string;
		paths: readonly string[];
	}

	const EXAMPLES: readonly MathExample[] = [
		{
			id: 'integral',
			label: 'Integral',
			latex: CANVAS_DEMO_LATEX.integral,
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
			<span class="mode-pill">
				<Icon name="capture" size={13} />
				<span>Capture</span>
				<kbd>C</kbd>
			</span>
			<h2 id="capture-demo-heading" class="tile-heading">Region capture to editable KaTeX</h2>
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
		class="demo-stage"
	>
		<div class="ink-column">
			<div class="capture-box">
				<span class="handle tl" aria-hidden="true"></span>
				<span class="handle tr" aria-hidden="true"></span>
				<span class="handle bl" aria-hidden="true"></span>
				<span class="handle br" aria-hidden="true"></span>
				<span class="capture-tag" aria-hidden="true">Snaps to strokes</span>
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
					<Icon name="sigma" size={12} />
					<span>ONNX Worker</span>
				</span>
				<span class="tab-icons">
					<Icon name="refresh-cw" size={12} />
					<Icon name="copy" size={12} />
					<Icon name="maximize-2" size={12} />
				</span>
			</div>
		</div>

		<div class="popover-card">
			<div class="popover-bar">
				<span class="popover-label">KaTeX preview</span>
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
			<span class="sr-only" aria-live="polite">
				{copied ? `Copied ${current.label} LaTeX to clipboard.` : ''}
			</span>
		</div>
	</div>
</section>

<style>
	.demo-tile {
		box-sizing: border-box;
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
	}

	.tile-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}

	.tile-title-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		min-inline-size: 0;
	}

	.mode-pill {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding-inline: var(--space-2);
		padding-block: var(--space-0-5);
		border-radius: var(--radius-sm);
		background: var(--color-info-subtle);
		color: var(--color-info);
		font-size: var(--text-xs);
		font-weight: 500;
		border: 1px solid color-mix(in oklch, var(--color-info) 28%, transparent);
	}

	.mode-pill kbd {
		background: var(--color-bg-subtle);
		border-color: color-mix(in oklch, var(--color-info) 30%, transparent);
		color: var(--color-info);
		font-size: var(--text-xs);
		padding: 0 var(--space-1);
	}

	.tile-heading {
		margin: 0;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: var(--leading-tight);
		color: var(--color-fg);
	}

	.tablist {
		display: inline-flex;
		flex-wrap: wrap;
		gap: var(--space-0-5);
		padding: var(--space-0-5);
		background: var(--color-bg-muted);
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

	.demo-stage {
		flex: 1 1 auto;
		min-inline-size: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		gap: var(--space-3-5);
		align-items: stretch;
	}

	.ink-column {
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}

	.capture-box {
		box-sizing: border-box;
		position: relative;
		flex: 1 1 auto;
		display: grid;
		place-items: center;
		min-block-size: 9rem;
		padding: var(--space-3-5);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1rem 1rem;
		border: 1.5px solid var(--color-info);
		border-radius: var(--radius-md);
		box-shadow: inset 0 0 0 1px var(--color-selection-fill);
	}

	.capture-tag {
		position: absolute;
		inset-block-start: var(--space-1-5);
		inset-inline-start: var(--space-2);
		font-family: var(--font-mono);
		font-size: var(--text-xs);
		color: var(--color-info);
		opacity: 0.85;
	}

	.handle {
		position: absolute;
		inline-size: 0.45rem;
		block-size: 0.45rem;
		background: var(--color-bg-subtle);
		border: 1.5px solid var(--color-info);
		border-radius: 2px;
	}

	.handle.tl {
		inset-block-start: -0.25rem;
		inset-inline-start: -0.25rem;
	}

	.handle.tr {
		inset-block-start: -0.25rem;
		inset-inline-end: -0.25rem;
	}

	.handle.bl {
		inset-block-end: -0.25rem;
		inset-inline-start: -0.25rem;
	}

	.handle.br {
		inset-block-end: -0.25rem;
		inset-inline-end: -0.25rem;
	}

	.handwriting {
		inline-size: 100%;
		max-inline-size: 17.5rem;
		block-size: auto;
		color: var(--color-fg);
		margin-block-start: var(--space-2);
	}

	.capture-tab-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		color: var(--color-fg-subtle);
		font-size: var(--text-xs);
	}

	.tab-chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-family: var(--font-mono);
		color: var(--color-fg-muted);
	}

	.tab-icons {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.popover-card {
		box-sizing: border-box;
		min-inline-size: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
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
		font-weight: 500;
		color: var(--color-fg-muted);
	}

	.popover-meta {
		font-family: var(--font-mono);
		color: var(--color-fg-subtle);
	}

	.popover-card :global(.katex-preview) {
		box-sizing: border-box;
		flex: 1 1 auto;
		display: grid;
		place-items: center;
		min-block-size: 6rem;
		padding: var(--space-2-5);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-sm);
		color: var(--color-fg);
	}

	.latex-bar {
		box-sizing: border-box;
		min-inline-size: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-inline: var(--space-2);
		padding-block: var(--space-1);
		background: var(--color-bg-muted);
		border-radius: var(--radius-sm);
	}

	.latex-code {
		min-inline-size: 0;
		background: transparent;
		padding: 0;
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.copy-btn {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		flex-shrink: 0;
		min-block-size: 1.625rem;
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xs);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease;
	}

	.copy-btn:hover {
		background: var(--color-bg);
	}

	.copy-btn.copied {
		border-color: var(--color-success);
		color: var(--color-success);
	}

	.sr-only {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
