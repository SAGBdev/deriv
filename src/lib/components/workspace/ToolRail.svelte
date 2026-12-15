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
		onUndo,
		onRedo,
		onRequestClear,
		onFitAll,
		onResetView,
		onToggleSettings,
		onCycleTheme,
		onToggleSidebar
	}: Props = $props();
</script>

<nav class={['tool-rail', { thin: sidebarThin }]} aria-label="Deriv toolbar">
	<div class="rail-main">
		<div class="rail-group" role="group" aria-label="Canvas mode">
			<button
				type="button"
				class={['tool-btn', 'mode-select', { active: effectiveMode === 'select' }]}
				onclick={() => onSetMode('select')}
				aria-label="Select"
				title="Select mode (S) or hold Ctrl"
			>
				<Icon name="select" />
				<span class="btn-label">Select</span>
				<kbd class="btn-shortcut">Ctrl or S</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-write', { active: effectiveMode === 'write' }]}
				onclick={() => onSetMode('write')}
				aria-label="Write"
				title="Write mode (W)"
			>
				<Icon name="write" />
				<span class="btn-label">Write</span>
				<kbd class="btn-shortcut">W</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-erase', { active: effectiveMode === 'erase' }]}
				onclick={() => onSetMode('erase')}
				aria-label="Erase"
				title="Erase strokes (E)"
			>
				<Icon name="erase" />
				<span class="btn-label">Erase</span>
				<kbd class="btn-shortcut">E</kbd>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onDeleteSelected}
				disabled={!hasSelection}
				aria-label="Delete selected"
				title="Delete selected capture and strokes (Del)"
			>
				<Icon name="trash" />
				<span class="btn-label">Delete</span>
				<kbd class="btn-shortcut">Del</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-capture', { active: effectiveMode === 'capture' }]}
				onclick={() => onSetMode('capture')}
				aria-label="Capture"
				title="Capture region for OCR (C)"
			>
				<Icon name="capture" />
				<span class="btn-label">Capture</span>
				<kbd class="btn-shortcut">C</kbd>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onImportScreenshot}
				aria-label="Import screenshot"
				title="Import screenshot (or Ctrl+V to paste)"
			>
				<Icon name="image-plus" />
				<span class="btn-label">Import</span>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onUndo}
				disabled={undoCount === 0}
				aria-label="Undo"
				title="Undo (Ctrl+Z)"
			>
				<Icon name="undo" />
				<span class="btn-label">Undo</span>
				<kbd class="btn-shortcut">Ctrl+Z</kbd>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onRedo}
				disabled={redoCount === 0}
				aria-label="Redo"
				title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
			>
				<Icon name="redo" />
				<span class="btn-label">Redo</span>
				<kbd class="btn-shortcut">Ctrl+Y</kbd>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onRequestClear}
				disabled={!hasContent}
				aria-label="Clear"
				title="Clear canvas (X)"
			>
				<Icon name="x-circle" />
				<span class="btn-label">Clear</span>
				<kbd class="btn-shortcut">X</kbd>
			</button>
		</div>

		<div class="rail-divider"></div>

		<div class="rail-group size-group" role="group" aria-label="Pen size">
			{#each PEN_SIZES as size (size.label)}
				<button
					type="button"
					class={['size-btn', { active: penWidth === size.width }]}
					onclick={() => onSetPenWidth(size.width)}
					title="Pen size {size.label}"
				>
					{size.label}
				</button>
			{/each}
		</div>

		<div class="rail-divider"></div>

		<div class="rail-group">
			<button
				type="button"
				class="tool-btn"
				onclick={onFitAll}
				disabled={!hasContent}
				aria-label="Center on content"
				title="Center on everything (F)"
			>
				<Icon name="crosshair" />
				<span class="btn-label">Center</span>
				<kbd class="btn-shortcut">F</kbd>
			</button>
			<button type="button" class="zoom-btn" onclick={onResetView} title="Reset view (0)">
				{zoomPercent}%
			</button>
		</div>

		<div class="rail-divider"></div>

		<div class="rail-group provider-group">
			<button
				type="button"
				class={['tool-btn', 'model-trigger', { active: settingsOpen }]}
				onclick={onToggleSettings}
				aria-label="OCR settings"
				aria-expanded={settingsOpen}
				title="OCR model: {activeModelSummary}"
			>
				<Icon name="sliders" />
				<span class="btn-label model-trigger-label">{activeModelSummary}</span>
			</button>
		</div>
	</div>

	<div class="rail-footer">
		<button
			type="button"
			class="tool-btn theme-btn"
			onclick={onCycleTheme}
			aria-label="Theme: {themeLabel}"
			title="Theme: {themeLabel} (click to switch)"
		>
			{#if themePref === 'light'}
				<Icon name="sun" />
			{:else if themePref === 'dark'}
				<Icon name="moon" />
			{:else}
				<Icon name="sun-moon" />
			{/if}
			<span class="btn-label">Theme: {themeLabel}</span>
		</button>
		<button
			type="button"
			class="tool-btn sidebar-toggle"
			onclick={onToggleSidebar}
			aria-label={sidebarThin ? 'Expand sidebar' : 'Collapse sidebar'}
			title={sidebarThin ? 'Wide sidebar ([)' : 'Thin sidebar ([)'}
		>
			<Icon name={sidebarThin ? 'panel-left-open' : 'panel-left-close'} />
			<span class="btn-label">Collapse</span>
			<kbd class="btn-shortcut">[</kbd>
		</button>

		<BrandMark thin={sidebarThin} />
	</div>
</nav>

<style>
	/* Base / mobile: recessed shell rail behind the elevated canvas sheet */
	.tool-rail {
		position: relative;
		z-index: 1;
		width: 100%;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 8px 12px 6px;
		background: transparent;
		flex-shrink: 0;
	}

	.rail-main {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.rail-group {
		display: flex;
		align-items: center;
		gap: 3px;
	}

	.rail-divider {
		width: 1px;
		height: 18px;
		background: var(--color-border-subtle);
	}

	.rail-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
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
		padding: 7px 10px;
		border-radius: var(--radius-sm);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease,
			color var(--motion) ease,
			opacity var(--motion) ease;
	}

	.tool-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		overflow: hidden;
	}

	.btn-label,
	.btn-shortcut {
		display: none;
		transition: opacity var(--motion) ease;
	}

	.btn-shortcut {
		margin-left: auto;
		font-size: var(--text-xs);
		opacity: 0.65;
	}

	.tool-btn.active .btn-shortcut {
		background: transparent;
		border-color: color-mix(in oklab, currentColor 32%, transparent);
		color: currentColor;
		opacity: 0.85;
	}

	button:hover:not(:disabled):not(.active) {
		background: var(--color-accent-subtle);
	}

	button.mode-erase:hover:not(:disabled):not(.active) {
		background: var(--color-warning-subtle);
		color: var(--color-warning);
	}

	button.mode-capture:hover:not(:disabled):not(.active) {
		background: var(--color-info-subtle);
		color: var(--color-info);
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
		border-color: color-mix(in oklab, var(--color-warning) 45%, transparent);
		color: var(--color-warning);
	}

	button.mode-erase.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklab, var(--color-warning) 70%, transparent);
	}

	button.mode-capture.active {
		background: var(--color-info-subtle);
		border-color: color-mix(in oklab, var(--color-info) 45%, transparent);
		color: var(--color-info);
	}

	button.mode-capture.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklab, var(--color-info) 70%, transparent);
	}

	button.size-btn {
		padding: 5px 8px;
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

	@media (min-width: 768px) {
		.tool-rail {
			width: 224px;
			height: 100%;
			flex-direction: column;
			justify-content: space-between;
			align-items: stretch;
			padding: 16px 10px;
			overflow-x: hidden;
			overflow-y: auto;
			transition: width var(--motion) ease;
		}

		.rail-main {
			flex-direction: column;
			flex-wrap: nowrap;
			align-items: stretch;
			gap: 10px;
		}

		.rail-group {
			flex-direction: column;
			align-items: stretch;
			gap: 4px;
		}

		/* Keep identical height & left icon inset in both wide (224px) and thin (68px) modes */
		.tool-btn {
			height: 36px;
			padding: 0 15px;
			justify-content: flex-start;
		}

		.btn-label,
		.btn-shortcut {
			display: inline;
		}

		.size-group {
			flex-direction: row;
			gap: 2px;
		}

		.size-group .size-btn {
			flex: 1;
			min-width: 0;
			height: 28px;
			padding: 0;
			text-align: center;
		}

		.zoom-btn {
			height: 32px;
			padding: 0 4px;
			text-align: center;
		}

		.rail-divider {
			width: 100%;
			height: 1px;
		}

		.rail-footer {
			flex-direction: column;
			align-items: stretch;
			gap: 10px;
		}

		button.sidebar-toggle {
			display: inline-flex;
		}

		/* Thin desktop sidebar: icons stay pinned to exact same coordinates; labels clip & fade cleanly */
		.tool-rail.thin {
			width: 68px;
		}

		.tool-rail.thin .btn-label,
		.tool-rail.thin .btn-shortcut {
			opacity: 0;
			pointer-events: none;
		}

		.tool-rail.thin .size-group {
			flex-direction: column;
			gap: 4px;
		}

		.tool-rail.thin .size-group .size-btn {
			flex: none;
			width: 100%;
			height: 28px;
		}

		.tool-rail.thin .zoom-btn {
			font-size: var(--text-xs);
		}
	}
</style>
