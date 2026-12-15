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
</script>

<nav class={['tool-rail', { thin: sidebarThin }]} aria-label="Deriv toolbar">
	<div class="rail-main">
		<div class="rail-group mode-group" role="group" aria-label="Canvas mode">
			<button
				type="button"
				class={['tool-btn', 'mode-select', { active: effectiveMode === 'select' }]}
				onclick={() => onSetMode('select')}
				aria-label="Select"
				aria-pressed={effectiveMode === 'select'}
				title="Select mode (S) or hold Ctrl"
			>
				<Icon name="select" />
				<span class="btn-label">Select</span>
				<kbd class="btn-shortcut">S</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-write', { active: effectiveMode === 'write' }]}
				onclick={() => onSetMode('write')}
				aria-label="Write"
				aria-pressed={effectiveMode === 'write'}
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
				aria-pressed={effectiveMode === 'erase'}
				title="Erase strokes (E)"
			>
				<Icon name="erase" />
				<span class="btn-label">Erase</span>
				<kbd class="btn-shortcut">E</kbd>
			</button>
			<button
				type="button"
				class={['tool-btn', 'mode-capture', { active: effectiveMode === 'capture' }]}
				onclick={() => onSetMode('capture')}
				aria-label="Capture"
				aria-pressed={effectiveMode === 'capture'}
				title="Capture region for OCR (C)"
			>
				<Icon name="capture" />
				<span class="btn-label">Capture</span>
				<kbd class="btn-shortcut">C</kbd>
			</button>
		</div>

		<div class="rail-group size-group" role="group" aria-label="Pen size">
			{#each PEN_SIZES as size (size.label)}
				<button
					type="button"
					class={['size-btn', { active: penWidth === size.width }]}
					onclick={() => onSetPenWidth(size.width)}
					aria-pressed={penWidth === size.width}
					title="Pen size {size.label}"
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
				title="Import screenshot (or Ctrl+V to paste)"
			>
				<Icon name="image-plus" />
				<span class="btn-label">Import</span>
			</button>
			<button
				type="button"
				class="tool-btn"
				onclick={onCaptureCamera}
				aria-label="Take photo with camera"
				title="Take photo with camera"
			>
				<Icon name="camera" />
				<span class="btn-label">Camera</span>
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
				class="tool-btn action-danger"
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
				class="tool-btn action-danger"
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

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Canvas view">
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
			<button
				type="button"
				class="zoom-btn"
				onclick={onResetView}
				aria-label="Reset zoom ({zoomPercent}%)"
				title="Reset view (0)"
			>
				<span class="zoom-value">{zoomPercent}%</span>
				<kbd class="btn-shortcut">0</kbd>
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
				aria-pressed={settingsOpen}
				title="OCR model: {activeModelSummary}"
			>
				<Icon name="sliders" />
				<span class="btn-label model-trigger-label">{activeModelSummary}</span>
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
		</div>

		<BrandMark thin={sidebarThin} />
	</div>
</nav>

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
		gap: 8px;
		padding-block: 8px 6px;
		padding-inline: 12px;
		background: transparent;
		flex-shrink: 0;
	}

	.rail-main {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 6px;
		min-inline-size: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.rail-main::-webkit-scrollbar {
		display: none;
	}

	.rail-group {
		display: flex;
		align-items: center;
		gap: 2px;
		flex-shrink: 0;
	}

	.mode-group,
	.size-group {
		background: color-mix(in oklab, var(--color-fg) 3.5%, transparent);
		border: 1px solid var(--color-border-subtle);
		border-radius: var(--radius-md);
		padding: 2px;
	}

	.rail-divider {
		inline-size: 1px;
		block-size: 18px;
		background: var(--color-border-subtle);
		flex-shrink: 0;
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
		padding-block: 7px;
		padding-inline: 10px;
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
		margin-inline-start: auto;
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
		padding-block: 5px;
		padding-inline: 8px;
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
			inline-size: var(--sidebar-width, 224px);
			block-size: 100%;
			flex-direction: column;
			justify-content: space-between;
			align-items: stretch;
			padding-block: 12px;
			padding-inline: 10px;
			overflow-x: hidden;
			overflow-y: auto;
			transition: inline-size var(--motion) ease;
		}

		.rail-main {
			flex-direction: column;
			flex-wrap: nowrap;
			align-items: stretch;
			gap: 6px;
			overflow-x: visible;
		}

		.rail-group {
			flex-direction: column;
			align-items: stretch;
			gap: 2px;
		}

		/* Keep identical height & left icon inset in both wide (224px) and thin (68px) modes */
		.tool-btn {
			block-size: 32px;
			padding-block: 0;
			padding-inline: 15px;
			justify-content: flex-start;
		}

		/* Compensate for .mode-group (1px border + 2px padding = 3px) so all icons share one vertical axis */
		.mode-group .tool-btn {
			padding-inline: 12px;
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
			min-inline-size: 0;
			block-size: 26px;
			padding: 0;
			text-align: center;
		}

		.zoom-btn {
			display: flex;
			align-items: center;
			justify-content: space-between;
			block-size: 28px;
			padding-block: 0;
			padding-inline: 15px;
			font-size: var(--text-xs);
			color: var(--color-fg-muted);
		}

		.model-trigger:not(.active) {
			background: color-mix(in oklab, var(--color-fg) 2.5%, transparent);
			border-color: var(--color-border-subtle);
		}

		.rail-divider {
			inline-size: 100%;
			block-size: 1px;
			margin-block: 2px;
		}

		.rail-footer {
			flex-direction: column;
			align-items: stretch;
			gap: 8px;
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
			gap: 2px;
		}

		.tool-rail.thin .size-group .size-btn {
			flex: none;
			inline-size: 100%;
			block-size: 22px;
		}

		.tool-rail.thin .zoom-btn {
			justify-content: center;
			padding-inline: 0;
		}

		.tool-rail.thin .zoom-btn .btn-shortcut {
			display: none;
		}
	}
</style>
