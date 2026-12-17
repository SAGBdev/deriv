<script lang="ts">
	import katex from 'katex';
	import 'katex/dist/katex.min.css';
	import Icon from '#lib/components/ui/Icon.svelte';

	interface MathExample {
		id: string;
		label: string;
		latex: string;
		svgLabel: string;
		paths: readonly string[];
	}

	const EXAMPLES: readonly MathExample[] = [
		{
			id: 'integral',
			label: 'Integral',
			latex: '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
			svgLabel: 'Handwritten definite integral from 0 to 1 of x squared dx equals one third',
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
			svgLabel: 'Handwritten quadratic formula',
			paths: [
				// x =
				'M 18 46 L 34 62',
				'M 34 46 L 18 62',
				'M 46 50 L 66 50',
				'M 46 58 L 66 58',
				// fraction bar
				'M 80 54 L 226 54',
				// -b
				'M 86 35 L 98 35',
				'M 106 18 L 105 42',
				'M 105 33 C 116 26, 122 39, 106 41',
				// +/-
				'M 130 33 L 142 33',
				'M 136 27 L 136 39',
				'M 130 43 L 142 43',
				// sqrt
				'M 150 36 L 155 44 L 164 20 L 218 20',
				// b^2 - 4ac inside sqrt
				'M 170 25 L 169 42 C 177 36, 180 43, 170 42',
				'M 184 26 L 190 25 L 185 31 L 191 31',
				'M 196 36 L 204 36',
				'M 210 27 L 207 38 L 216 38',
				// 2a
				'M 140 68 C 145 62, 154 66, 148 75 L 139 83 L 154 83',
				'M 166 72 C 156 71, 155 83, 165 83 C 170 83, 171 75, 171 72 L 172 83'
			]
		},
		{
			id: 'derivative',
			label: 'Chain rule',
			latex: '\\frac{d}{dx}\\sin(x^2) = 2x\\cos(x^2)',
			svgLabel: 'Handwritten chain rule derivative of sine of x squared',
			paths: [
				// d/dx
				'M 24 26 C 14 25, 14 40, 23 40 C 27 40, 27 28, 27 16 L 27 40',
				'M 12 49 L 44 49',
				'M 21 63 C 13 62, 13 77, 21 77 C 24 77, 25 65, 25 55 L 25 77',
				'M 32 63 L 43 77',
				'M 43 63 L 32 77',
				// sin(x^2)
				'M 64 46 C 55 43, 55 51, 63 54 C 70 57, 62 64, 54 60',
				'M 73 46 L 73 61',
				'M 73 39 L 74 40',
				'M 82 61 L 82 47 C 87 44, 94 46, 94 61',
				'M 106 38 C 100 48, 100 60, 106 68',
				'M 113 46 L 126 62',
				'M 126 46 L 113 62',
				'M 131 37 C 135 33, 141 36, 137 42 L 130 47 L 140 47',
				'M 145 38 C 151 48, 151 60, 145 68',
				// =
				'M 162 49 L 178 49',
				'M 162 58 L 178 58',
				// 2x cos
				'M 188 45 C 193 39, 202 42, 196 51 L 188 61 L 202 61',
				'M 209 47 L 222 61',
				'M 222 47 L 209 61',
				'M 238 47 C 228 46, 227 62, 238 61'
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
					viewBox="0 0 250 100"
					fill="none"
					role="img"
					aria-label={current.svgLabel}
				>
					{#each current.paths as d (d)}
						<path
							{d}
							stroke="currentColor"
							stroke-width="2.6"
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
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
		gap: var(--space-4);
		align-items: stretch;
	}

	.ink-pane,
	.output-pane {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		justify-content: space-between;
	}

	.capture-box {
		position: relative;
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
		max-inline-size: 16.5rem;
		block-size: auto;
		color: var(--color-fg);
	}

	.pane-caption {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
	}

	.katex-preview {
		display: grid;
		place-items: center;
		min-block-size: 6rem;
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
