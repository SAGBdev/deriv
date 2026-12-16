<script lang="ts">
	import type { CanvasMode } from '#lib/canvas/types.ts';
	import type { ThemePreference } from '#lib/theme.ts';
	import { PEN_SIZES } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import BrandMark from './BrandMark.svelte';

	interface Props {
		effectiveMode: CanvasMode;
		penWidth: number;
		zoomPercent: number;
		undoCount: number;
		redoCount: number;
		hasContent: boolean;
		hasSelection: boolean;
		settingsOpen: boolean;
		activeModelSummary: string;
		themePref: ThemePreference;
		themeLabel: string;
		sidebarThin: boolean;
		onSetMode: (mode: CanvasMode) => void;
		onSetPenWidth: (width: number) => void;
		onDeleteSelected: () => void;
		onImportScreenshot: () => void;
		onCaptureCamera: () => void;
		onUndo: () => void;
		onRedo: () => void;
		onRequestClear: () => void;
		onFitAll: () => void;
		onResetView: () => void;
		onToggleSettings: () => void;
		onCycleTheme: () => void;
		onToggleSidebar: () => void;
	}

	let {
		effectiveMode,
		penWidth,
		zoomPercent,
		undoCount,
		redoCount,
		hasContent,
		hasSelection,
		settingsOpen,
		activeModelSummary,
		themePref,
		themeLabel,
		sidebarThin,
		onSetMode,
		onSetPenWidth,
		onDeleteSelected,
		onImportScreenshot,
		onCaptureCamera,
		onUndo,
		onRedo,
		onRequestClear,
		onFitAll,
		onResetView,
		onToggleSettings,
		onCycleTheme,
		onToggleSidebar
	}: Props = $props();

	interface FloatingTooltip {
		text: string;
		top: number;
	}

	let hasOverflowEnd = $state(false);
	let tooltip = $state<FloatingTooltip | null>(null);
	const activeTooltip = $derived(sidebarThin ? tooltip : null);

	function attachScrollObserver(el: HTMLElement) {
		const update = () => {
			hasOverflowEnd = el.scrollWidth - el.clientWidth - el.scrollLeft > 2;
		};
		update();
		el.addEventListener('scroll', update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(el);
		return () => {
			el.removeEventListener('scroll', update);
			observer.disconnect();
		};
	}

	function showTooltip(target: EventTarget | null) {
		if (!sidebarThin || !(target instanceof HTMLElement)) {
			tooltip = null;
			return;
		}
		const btn = target.closest<HTMLButtonElement>('button[data-tooltip]');
		const text = btn?.dataset.tooltip;
		if (!btn || !text) {
			tooltip = null;
			return;
		}
		const rect = btn.getBoundingClientRect();
		tooltip = { text, top: rect.top + rect.height / 2 };
	}

	function hideTooltip() {
		tooltip = null;
	}
</script>

<aside
	class={['tool-rail', { thin: sidebarThin }]}
	aria-label="Deriv toolbar"
	onfocusin={(e) => showTooltip(e.target)}
	onfocusout={hideTooltip}
	onpointerover={(e) => showTooltip(e.target)}
	onpointerleave={hideTooltip}
>
	<div
		class={['rail-main', { 'has-overflow-end': hasOverflowEnd }]}
		role="toolbar"
		aria-label="Canvas tools"
		{@attach attachScrollObserver}
	>
		<div class="rail-group mode-group" role="group" aria-label="Canvas mode">
			<button
				type="button"
				class={['tool-btn', 'mode-select', { active: effectiveMode === 'select' }]}
				onclick={() => onSetMode('select')}
				aria-label="Select"
				aria-pressed={effectiveMode === 'select'}
				data-tooltip="Select (S)"
				title={sidebarThin ? undefined : 'Select mode (S) or hold Ctrl'}
			>
				<Icon name="select" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Select</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>S</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-write', { active: effectiveMode === 'write' }]}
				onclick={() => onSetMode('write')}
				aria-label="Write"
				aria-pressed={effectiveMode === 'write'}
				data-tooltip="Write (W)"
				title={sidebarThin ? undefined : 'Write mode (W)'}
			>
				<Icon name="write" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Write</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>W</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-erase', { active: effectiveMode === 'erase' }]}
				onclick={() => onSetMode('erase')}
				aria-label="Erase"
				aria-pressed={effectiveMode === 'erase'}
				data-tooltip="Erase (E)"
				title={sidebarThin ? undefined : 'Erase strokes (E)'}
			>
				<Icon name="erase" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Erase</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>E</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-capture', { active: effectiveMode === 'capture' }]}
				onclick={() => onSetMode('capture')}
				aria-label="Capture"
				aria-pressed={effectiveMode === 'capture'}
				data-tooltip="Capture (C)"
				title={sidebarThin ? undefined : 'Capture region for OCR (C)'}
			>
				<Icon name="capture" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Capture</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>C</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-link', { active: effectiveMode === 'link' }]}
				onclick={() => onSetMode('link')}
				aria-label="Link"
				aria-pressed={effectiveMode === 'link'}
				data-tooltip="Link captures (L)"
				title={sidebarThin ? undefined : 'Link captures into a multiline group (L)'}
			>
				<Icon name="link-2" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Link</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>L</kbd>
			</button>
		</div>

		<div class="rail-group size-group" role="group" aria-label="Pen size">
			{#each PEN_SIZES as size (size.label)}
				<button
					type="button"
					class={['size-btn', { active: penWidth === size.width }]}
					onclick={() => onSetPenWidth(size.width)}
					aria-pressed={penWidth === size.width}
					data-tooltip="Pen size {size.label}"
					title={sidebarThin ? undefined : `Pen size ${size.label}`}
				>
					{size.label}
				</button>
			{/each}
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Insert content">
			<button
				type="button"
				class="tool-btn"
				onclick={onImportScreenshot}
				aria-label="Import screenshot"
				data-tooltip="Import screenshot"
				title={sidebarThin ? undefined : 'Import screenshot (or Ctrl+V to paste)'}
			>
				<Icon name="image-plus" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Import</span>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onCaptureCamera}
				aria-label="Take photo with camera"
				data-tooltip="Take photo with camera"
				title={sidebarThin ? undefined : 'Take photo with camera'}
			>
				<Icon name="camera" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Camera</span>
			</button>
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Canvas actions">
			<button
				type="button"
				class="tool-btn"
				onclick={onUndo}
				disabled={undoCount === 0}
				aria-label="Undo"
				data-tooltip="Undo (Ctrl+Z)"
				title={sidebarThin ? undefined : 'Undo (Ctrl+Z)'}
			>
				<Icon name="undo" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Undo</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>Ctrl+Z</kbd>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onRedo}
				disabled={redoCount === 0}
				aria-label="Redo"
				data-tooltip="Redo (Ctrl+Y)"
				title={sidebarThin ? undefined : 'Redo (Ctrl+Y or Ctrl+Shift+Z)'}
			>
				<Icon name="redo" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Redo</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>Ctrl+Y</kbd>
			</button>
			<button
				type="button"
				class="tool-btn action-danger"
				onclick={onDeleteSelected}
				disabled={!hasSelection}
				aria-label="Delete selected"
				data-tooltip="Delete selected (Del)"
				title={sidebarThin ? undefined : 'Delete selected capture and strokes (Del)'}
			>
				<Icon name="trash" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Delete</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>Del</kbd>
			</button>
			<button
				type="button"
				class="tool-btn action-danger"
				onclick={onRequestClear}
				disabled={!hasContent}
				aria-label="Clear"
				data-tooltip="Clear canvas (X)"
				title={sidebarThin ? undefined : 'Clear canvas (X)'}
			>
				<Icon name="x-circle" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Clear</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>X</kbd>
			</button>
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Canvas view">
			<button
				type="button"
				class="tool-btn"
				onclick={onFitAll}
				disabled={!hasContent}
				aria-label="Center on content"
				data-tooltip="Center on content (F)"
				title={sidebarThin ? undefined : 'Center on everything (F)'}
			>
				<Icon name="crosshair" />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Center</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>F</kbd>
			</button>
			<button
				type="button"
				class="zoom-btn"
				onclick={onResetView}
				aria-label="Reset zoom ({zoomPercent}%)"
				data-tooltip="Reset view (0)"
				title={sidebarThin ? undefined : 'Reset view (0)'}
			>
				<span class="zoom-value">{zoomPercent}%</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>0</kbd>
			</button>
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group provider-group" role="group" aria-label="OCR model">
			<button
				type="button"
				class={['tool-btn', 'model-trigger', { active: settingsOpen }]}
				onclick={onToggleSettings}
				aria-label="OCR settings"
				aria-expanded={settingsOpen}
				aria-controls="ocr-settings-panel"
				data-tooltip="Global default OCR: {activeModelSummary}"
				title={sidebarThin ? undefined : `Global default OCR: ${activeModelSummary}`}
			>
				<Icon name="sliders" />
				<span class="btn-label model-trigger-label" aria-hidden={sidebarThin || undefined}>
					{activeModelSummary}
				</span>
			</button>
		</div>
	</div>

	<div class="rail-footer">
		<div class="rail-group" role="group" aria-label="Workspace preferences">
			<button
				type="button"
				class="tool-btn theme-btn"
				onclick={onCycleTheme}
				aria-label="Theme: {themeLabel}"
				data-tooltip="Theme: {themeLabel}"
				title={sidebarThin ? undefined : `Theme: ${themeLabel} (click to switch)`}
			>
				{#if themePref === 'light'}
					<Icon name="sun" />
				{:else if themePref === 'dark'}
					<Icon name="moon" />
				{:else}
					<Icon name="sun-moon" />
				{/if}
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Theme: {themeLabel}</span>
			</button>
			<button
				type="button"
				class="tool-btn sidebar-toggle"
				onclick={onToggleSidebar}
				aria-label={sidebarThin ? 'Expand sidebar' : 'Collapse sidebar'}
				aria-expanded={!sidebarThin}
				data-tooltip="Expand sidebar ([)"
				title={sidebarThin ? undefined : 'Thin sidebar ([)'}
			>
				<Icon name={sidebarThin ? 'panel-left-open' : 'panel-left-close'} />
				<span class="btn-label" aria-hidden={sidebarThin || undefined}>Collapse</span>
				<kbd class="btn-shortcut" aria-hidden={sidebarThin || undefined}>[</kbd>
			</button>
		</div>

		<BrandMark thin={sidebarThin} />
	</div>

	{#if activeTooltip}
		<div class="rail-tooltip" role="tooltip" style:inset-block-start="{activeTooltip.top}px">
			{activeTooltip.text}
		</div>
	{/if}
</aside>

<style>
	/* Base / mobile: single-row scrollable shell rail behind the elevated canvas sheet */
	.tool-rail {
		position: relative;
		z-index: 1;
		inline-size: 100%;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: var(--space-1);
		padding-inline: var(--space-3);
		background: transparent;
		flex-shrink: 0;
	}

	.rail-main {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: var(--space-1-5);
		min-inline-size: 0;
		padding-block: var(--space-1);
		padding-inline: var(--space-1);
		overflow-x: auto;
		scrollbar-width: none;
	}

	.rail-main.has-overflow-end {
		mask-image: linear-gradient(to right, black calc(100% - 1.5rem), transparent);
	}

	.rail-main::-webkit-scrollbar {
		display: none;
	}

	.rail-group {
		display: flex;
		align-items: center;
		gap: var(--space-0-5);
		flex-shrink: 0;
	}

	.mode-group,
	.size-group {
		background: color-mix(in oklch, var(--color-fg) 3.5%, transparent);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		padding: var(--space-0-5);
	}

	.rail-divider {
		inline-size: 1px;
		block-size: 1.125rem;
		background: var(--color-border-subtle);
		flex-shrink: 0;
	}

	.rail-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		flex-shrink: 0;
	}

	button {
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		letter-spacing: -0.006em;
		font-variant-numeric: tabular-nums;
		padding-block: var(--space-1-5);
		padding-inline: var(--space-2-5);
		border-radius: var(--radius-sm);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease,
			opacity var(--motion) ease,
			transform var(--motion) ease;
	}

	.tool-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2-5);
		overflow: hidden;
	}

	.btn-label,
	.btn-shortcut {
		display: none;
		transition: opacity var(--motion) ease;
	}

	.btn-shortcut {
		margin-inline-start: auto;
		font-size: var(--text-xs);
		opacity: 0.65;
	}

	.tool-btn.active .btn-shortcut {
		background: transparent;
		border-color: color-mix(in oklch, currentColor 32%, transparent);
		color: currentColor;
		opacity: 0.85;
	}

	button:hover:not(:disabled):not(.active) {
		background: var(--color-accent-subtle);
	}

	button:active:not(:disabled) {
		transform: scale(0.98);
	}

	button.mode-erase:hover:not(:disabled):not(.active) {
		background: var(--color-warning-subtle);
		color: var(--color-warning);
	}

	button.mode-capture:hover:not(:disabled):not(.active) {
		background: var(--color-info-subtle);
		color: var(--color-info);
	}

	button.mode-link:hover:not(:disabled):not(.active) {
		background: var(--color-chain-subtle);
		color: var(--color-chain);
	}

	button.mode-link.active {
		background: var(--color-chain);
		color: var(--color-accent-fg);
	}

	button.action-danger:hover:not(:disabled) {
		background: var(--color-danger-subtle);
		color: var(--color-danger);
	}

	button:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	button.active {
		background: var(--color-accent);
		color: var(--color-accent-fg);
	}

	button.active:hover:not(:disabled) {
		opacity: 0.88;
	}

	button.mode-erase.active {
		background: var(--color-warning-subtle);
		border-color: color-mix(in oklch, var(--color-warning) 45%, transparent);
		color: var(--color-warning);
	}

	button.mode-erase.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklch, var(--color-warning) 70%, transparent);
	}

	button.mode-capture.active {
		background: var(--color-info-subtle);
		border-color: color-mix(in oklch, var(--color-info) 45%, transparent);
		color: var(--color-info);
	}

	button.mode-capture.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklch, var(--color-info) 70%, transparent);
	}

	button.size-btn {
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.model-trigger-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.theme-btn {
		color: var(--color-fg-subtle);
	}

	button.sidebar-toggle {
		display: none;
		color: var(--color-fg-subtle);
	}

	button.sidebar-toggle:hover:not(:disabled) {
		color: var(--color-fg);
	}

	.rail-tooltip {
		display: none;
	}

	@media (min-width: 48rem) {
		.tool-rail {
			inline-size: var(--sidebar-width, var(--sidebar-width-wide));
			block-size: 100%;
			flex-direction: column;
			justify-content: space-between;
			align-items: stretch;
			padding-block: var(--sidebar-pad-block);
			padding-inline: var(--sidebar-pad-inline);
			overflow-x: hidden;
			overflow-y: auto;
			transition: inline-size var(--motion) ease;
		}

		.rail-main {
			flex-direction: column;
			flex-wrap: nowrap;
			align-items: stretch;
			gap: var(--space-1-5);
			padding: 0;
			overflow-x: visible;
		}

		.rail-main.has-overflow-end {
			mask-image: none;
		}

		.rail-group {
			flex-direction: column;
			align-items: stretch;
			gap: var(--space-0-5);
		}

		/* Keep identical height & left icon inset in both wide and thin modes */
		.tool-btn {
			min-block-size: 2rem;
			padding-block: var(--space-1);
			padding-inline: var(--sidebar-icon-inset);
			justify-content: flex-start;
		}

		/* Compensate for .mode-group (border + padding) so all icons share one vertical axis */
		.mode-group .tool-btn {
			padding-inline: calc(var(--sidebar-icon-inset) - var(--sidebar-group-inset));
		}

		.btn-label,
		.btn-shortcut {
			display: inline;
		}

		.size-group {
			flex-direction: row;
			gap: var(--space-0-5);
		}

		.size-group .size-btn {
			flex: 1;
			min-inline-size: 0;
			min-block-size: 1.75rem;
			padding: 0;
			text-align: center;
		}

		.zoom-btn {
			display: flex;
			align-items: center;
			justify-content: space-between;
			min-block-size: 1.75rem;
			padding-block: var(--space-1);
			padding-inline: var(--sidebar-icon-inset);
			font-size: var(--text-xs);
			color: var(--color-fg-muted);
		}

		.model-trigger:not(.active) {
			background: color-mix(in oklch, var(--color-fg) 2.5%, transparent);
			border-color: var(--color-border-subtle);
		}

		.rail-divider {
			inline-size: 100%;
			block-size: 1px;
			margin-block: var(--space-0-5);
		}

		.rail-footer {
			flex-direction: column;
			align-items: stretch;
			gap: var(--space-2);
		}

		button.sidebar-toggle {
			display: inline-flex;
		}

		/* Thin desktop sidebar: icons stay pinned to exact same coordinates; labels clip & fade cleanly */
		.tool-rail.thin .btn-label,
		.tool-rail.thin .btn-shortcut {
			opacity: 0;
			pointer-events: none;
		}

		.tool-rail.thin .size-group {
			flex-direction: column;
			gap: var(--space-0-5);
		}

		.tool-rail.thin .size-group .size-btn {
			flex: none;
			inline-size: 100%;
			min-block-size: 1.6rem;
		}

		.tool-rail.thin .zoom-btn {
			justify-content: center;
			padding-inline: 0;
		}

		.tool-rail.thin .zoom-btn .btn-shortcut {
			display: none;
		}

		.rail-tooltip {
			display: block;
			position: fixed;
			inset-inline-start: calc(var(--sidebar-width-thin) + var(--space-2));
			transform: translateY(-50%);
			z-index: 30;
			padding-block: var(--space-1);
			padding-inline: var(--space-2);
			border-radius: var(--radius-sm);
			border: 1px solid var(--color-border);
			background: var(--color-bg-subtle);
			color: var(--color-fg);
			font-size: var(--text-xs);
			font-weight: 500;
			line-height: var(--leading-tight);
			white-space: nowrap;
			box-shadow: var(--shadow-popover);
			pointer-events: none;
		}
	}
</style>
