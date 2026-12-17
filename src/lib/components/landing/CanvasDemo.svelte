<script lang="ts">
	import katex from 'katex';
	import 'katex/dist/katex.min.css';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface MathExample {
		id: string;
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
			latex: '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
			svgLabel: 'Handwritten definite integral from 0 to 1 of x squared dx equals one third',
			viewBox: '0 0 250 100',
			paths: [
				// integral sign
				'M 38 22 C 30 18, 28 28, 27 48 C 26 68, 24 80, 16 76',
				// upper limit 1
				'M 42 18 L 46 14 L 45 28',
				// lower limit 0
				'M 34 74 C 30 74, 29 84, 34 86 C 39 87, 41 78, 34 74',
				// x^2
				'M 56 46 L 72 64',
				'M 72 46 L 56 64',
				'M 78 36 C 82 31, 90 34, 86 42 L 77 49 L 89 49',
				// d x
				'M 114 48 C 102 47, 98 63, 108 64 C 115 65, 117 53, 117 34 L 117 64',
				'M 126 46 L 140 64',
				'M 140 46 L 126 64',
				// =
				'M 158 50 L 180 50',
				'M 158 59 L 180 59',
				// 1/3
				'M 204 28 L 210 23 L 210 42',
				'M 196 52 L 226 52',
				'M 202 64 C 209 59, 219 64, 213 71 C 221 73, 218 84, 203 82'
			]
		},
		{
			id: 'quadratic',
			label: 'Quadratic',
			latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
			svgLabel:
				'Handwritten quadratic formula: x equals minus b plus or minus square root of b squared minus 4ac over 2a',
			viewBox: '0 0 280 100',
			paths: [
				// x =
				'M 16 46 L 31 62',
				'M 31 46 L 16 62',
				'M 42 50 L 60 50',
				'M 42 58 L 60 58',
				// fraction bar
				'M 74 54 L 266 54',
				// -b
				'M 80 35 L 91 35',
				'M 99 18 L 98 42',
				'M 98 33 C 109 27, 114 40, 99 41',
				// +/-
				'M 122 33 L 134 33',
				'M 128 27 L 128 39',
				'M 122 43 L 134 43',
				// sqrt
				'M 142 36 L 147 44 L 155 20 L 260 20',
				// b^2
				'M 161 25 L 160 42 C 169 36, 172 43, 161 42',
				'M 174 26 L 180 25 L 175 31 L 181 31',
				// -
				'M 188 36 L 198 36',
				// 4
				'M 210 27 L 204 37 L 216 37',
				'M 213 27 L 213 43',
				// a
				'M 232 33 C 222 32, 221 43, 231 43 C 235 43, 236 36, 236 33 L 237 43',
				// c
				'M 254 34 C 245 32, 244 43, 254 42',
				// 2a
				'M 152 68 C 157 62, 166 66, 160 75 L 151 83 L 166 83',
				'M 179 72 C 169 71, 168 83, 178 83 C 183 83, 184 75, 184 72 L 185 83'
			]
		},
		{
			id: 'derivative',
			label: 'Chain rule',
			latex: '\\frac{d}{dx}\\sin(x^2) = 2x\\cos(x^2)',
			svgLabel:
				'Handwritten chain rule derivative of sine of x squared equals 2x cosine of x squared',
			viewBox: '0 0 320 100',
			paths: [
				// d/dx
				'M 22 26 C 12 25, 12 40, 21 40 C 25 40, 25 28, 25 16 L 25 40',
				'M 10 49 L 40 49',
				'M 19 63 C 11 62, 11 77, 19 77 C 22 77, 23 65, 23 55 L 23 77',
				'M 29 63 L 39 77',
				'M 39 63 L 29 77',
				// sin(x^2)
				'M 58 47 C 50 44, 50 52, 57 54 C 63 57, 56 63, 49 60',
				'M 66 47 L 66 61',
				'M 66 40 L 67 41',
				'M 74 61 L 74 48 C 79 45, 85 47, 85 61',
				'M 95 39 C 90 48, 90 60, 95 68',
				'M 101 47 L 113 61',
				'M 113 47 L 101 61',
				'M 117 38 C 121 34, 126 37, 122 42 L 116 47 L 126 47',
				'M 131 39 C 136 48, 136 60, 131 68',
				// =
				'M 146 50 L 160 50',
				'M 146 58 L 160 58',
				// 2x
				'M 170 46 C 175 40, 183 43, 177 51 L 170 61 L 183 61',
				'M 189 48 L 201 61',
				'M 201 48 L 189 61',
				// cos(x^2)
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
	const renderedKatex = $derived(
		katex.renderToString(current.latex, {
			displayMode: true,
			throwOnError: false,
			strict: false
		})
	);

	function handleTabKeydown(e: KeyboardEvent, index: number): void {
		let next: number;
		if (e.key === 'ArrowRight') next = (index + 1) % EXAMPLES.length;
		else if (e.key === 'ArrowLeft') next = (index - 1 + EXAMPLES.length) % EXAMPLES.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = EXAMPLES.length - 1;
		else return;

		e.preventDefault();
		activeIndex = next;
		const tabEl = document.getElementById(`demo-tab-${EXAMPLES[next].id}`);
		tabEl?.focus();
	}

	async function copyLatex(): Promise<void> {
		try {
			await navigator.clipboard.writeText(current.latex);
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

<div class="demo-frame">
	<div class="demo-header">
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
		<span class="badge">Preview</span>
	</div>

	<div
		id={`demo-panel-${current.id}`}
		role="tabpanel"
		aria-labelledby={`demo-tab-${current.id}`}
		class="demo-grid"
	>
		<div class="ink-pane">
			<div class="capture-box">
				<span class="handle tl" aria-hidden="true"></span>
				<span class="handle tr" aria-hidden="true"></span>
				<span class="handle bl" aria-hidden="true"></span>
				<span class="handle br" aria-hidden="true"></span>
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
			<span class="pane-caption">Handwritten capture region</span>
		</div>

		<div class="output-pane">
			<div class="katex-preview">
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				{@html renderedKatex}
			</div>
			<div class="latex-bar">
				<code class="latex-code">{current.latex}</code>
				<button
					type="button"
					class="copy-btn"
					onclick={() => void copyLatex()}
					aria-label={copied ? 'LaTeX copied' : 'Copy LaTeX'}
				>
					<Icon name={copied ? 'check' : 'copy'} size={14} />
					<span>{copied ? 'Copied' : 'Copy'}</span>
				</button>
			</div>
			<span class="sr-only" aria-live="polite">
				{copied ? `Copied ${current.label} LaTeX to clipboard.` : ''}
			</span>
		</div>
	</div>
</div>

<style>
	.demo-frame {
		box-sizing: border-box;
		min-inline-size: 0;
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--color-bg-subtle);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sheet);
		box-shadow: var(--shadow-sheet);
	}

	.demo-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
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
		min-block-size: 2rem;
		padding-inline: var(--space-3);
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

	.badge {
		font-size: var(--text-xs);
		font-weight: 500;
		color: var(--color-fg-subtle);
	}

	.demo-grid {
		min-inline-size: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		gap: var(--space-4);
		align-items: stretch;
	}

	.ink-pane,
	.output-pane {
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
		min-block-size: 8.5rem;
		padding: var(--space-3);
		background-color: var(--color-bg);
		background-image: radial-gradient(var(--color-canvas-dot) 1px, transparent 1px);
		background-size: 1rem 1rem;
		border: 1.5px solid var(--color-info);
		border-radius: var(--radius-md);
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
		max-inline-size: 19rem;
		block-size: auto;
		color: var(--color-fg);
	}

	.pane-caption {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.katex-preview {
		box-sizing: border-box;
		flex: 1 1 auto;
		display: grid;
		place-items: center;
		min-block-size: 6.5rem;
		padding: var(--space-3);
		background: var(--color-bg);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		color: var(--color-fg);
		overflow-x: auto;
	}

	.katex-preview :global(.katex-display) {
		margin: 0;
	}

	.latex-bar {
		box-sizing: border-box;
		min-inline-size: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1-5);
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
		min-block-size: 1.75rem;
		padding-inline: var(--space-2);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xs);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 500;
		cursor: pointer;
		transition: background-color var(--motion) ease;
	}

	.copy-btn:hover {
		background: var(--color-bg);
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
