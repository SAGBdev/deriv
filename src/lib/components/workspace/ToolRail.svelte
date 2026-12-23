<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ActiveModelCacheState } from '#lib/ocr/settings.svelte.ts';
	import type { ThemePreference } from '#lib/theme.ts';
	import { PEN_SIZES, type WorkspaceMode } from '#lib/workspace/types.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Tooltip from '#lib/components/ui/Tooltip.svelte';
	import BrandMark from '#lib/components/shared/BrandMark.svelte';

	interface Props {
		effectiveMode: WorkspaceMode;
		penWidth: number;
		zoomPercent: number;
		canZoomIn?: boolean;
		canZoomOut?: boolean;
		undoCount: number;
		redoCount: number;
		hasContent: boolean;
		hasSelection: boolean;
		settingsOpen: boolean;
		activeModelSummary: string;
		activeModelCacheState?: ActiveModelCacheState;
		themePref: ThemePreference;
		themeLabel: string;
		sidebarThin: boolean;
		onSetMode: (mode: WorkspaceMode) => void;
		onSetPenWidth: (width: number) => void;
		onDeleteSelected: () => void;
		onImportScreenshot: () => void;
		onCaptureCamera: () => void;
		onUndo: () => void;
		onRedo: () => void;
		onRequestClear: () => void;
		onFitAll: () => void;
		onZoomIn: () => void;
		onZoomOut: () => void;
		onResetView: () => void;
		onToggleSettings: () => void;
		onCycleTheme: () => void;
		onToggleSidebar: () => void;
	}

	let {
		effectiveMode,
		penWidth,
		zoomPercent,
		canZoomIn = zoomPercent < 800,
		canZoomOut = zoomPercent > 10,
		undoCount,
		redoCount,
		hasContent,
		hasSelection,
		settingsOpen,
		activeModelSummary,
		activeModelCacheState = null,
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
		onZoomIn,
		onZoomOut,
		onResetView,
		onToggleSettings,
		onCycleTheme,
		onToggleSidebar
	}: Props = $props();

	let hasOverflowEnd = $state(false);

	const modelCacheSuffix = $derived(
		activeModelCacheState === 'cached'
			? ' · Cached in browser (ready offline)'
			: activeModelCacheState === 'uncached'
				? ' · Downloads on first use'
				: ''
	);
	const modelAriaLabel = $derived(
		activeModelCacheState === 'cached'
			? `OCR settings: ${activeModelSummary} (cached in browser)`
			: `OCR settings: ${activeModelSummary}`
	);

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
</script>

<aside class={['tool-rail', { thin: sidebarThin }]} aria-label="Deriv toolbar">
	<div
		class={['rail-main', { 'has-overflow-end': hasOverflowEnd }]}
		role="toolbar"
		aria-label="Canvas tools"
		{@attach attachScrollObserver}
	>
		<div class="rail-group mode-group" role="group" aria-label="Canvas mode">
			<Tooltip text="Select (S)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class={['tool-btn', 'mode-select', { active: effectiveMode === 'select' }]}
						onclick={() => onSetMode('select')}
						aria-label="Select"
						aria-keyshortcuts="S"
						aria-pressed={effectiveMode === 'select'}
						title={sidebarThin ? undefined : 'Select mode (S) or hold Ctrl'}
						{...tooltipProps}
					>
						<Icon name="select" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Select</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="S"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Write (W)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class={['tool-btn', 'mode-write', { active: effectiveMode === 'write' }]}
						onclick={() => onSetMode('write')}
						aria-label="Write"
						aria-keyshortcuts="W"
						aria-pressed={effectiveMode === 'write'}
						title={sidebarThin ? undefined : 'Write mode (W)'}
						{...tooltipProps}
					>
						<Icon name="write" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Write</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="W"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Erase (E)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class={['tool-btn', 'mode-erase', { active: effectiveMode === 'erase' }]}
						onclick={() => onSetMode('erase')}
						aria-label="Erase"
						aria-keyshortcuts="E"
						aria-pressed={effectiveMode === 'erase'}
						title={sidebarThin ? undefined : 'Erase strokes (E)'}
						{...tooltipProps}
					>
						<Icon name="erase" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Erase</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="E"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Capture (C)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class={['tool-btn', 'mode-capture', { active: effectiveMode === 'capture' }]}
						onclick={() => onSetMode('capture')}
						aria-label="Capture"
						aria-keyshortcuts="C"
						aria-pressed={effectiveMode === 'capture'}
						title={sidebarThin ? undefined : 'Capture region for OCR (C)'}
						{...tooltipProps}
					>
						<Icon name="capture" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Capture</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="C"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Link captures (L)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class={['tool-btn', 'mode-link', { active: effectiveMode === 'link' }]}
						onclick={() => onSetMode('link')}
						aria-label="Link"
						aria-keyshortcuts="L"
						aria-pressed={effectiveMode === 'link'}
						title={sidebarThin ? undefined : 'Link captures into a multiline group (L)'}
						{...tooltipProps}
					>
						<Icon name="link-2" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Link</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="L"></kbd>
					</button>
				{/snippet}
			</Tooltip>
		</div>

		<div class="rail-group size-group" role="group" aria-label="Pen size">
			{#each PEN_SIZES as size (size.label)}
				<Tooltip text="Pen size {size.label}" enabled={sidebarThin} tooltipClass="rail-tooltip">
					{#snippet trigger(tooltipProps)}
						<button
							type="button"
							class={['size-btn', { active: penWidth === size.width }]}
							onclick={() => onSetPenWidth(size.width)}
							aria-pressed={penWidth === size.width}
							title={sidebarThin ? undefined : `Pen size ${size.label}`}
							{...tooltipProps}
						>
							{size.label}
						</button>
					{/snippet}
				</Tooltip>
			{/each}
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Insert content">
			<Tooltip text="Import screenshot" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn"
						onclick={onImportScreenshot}
						aria-label="Import screenshot"
						title={sidebarThin ? undefined : 'Import screenshot (or Ctrl+V to paste)'}
						{...tooltipProps}
					>
						<Icon name="image-plus" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Import</span>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Take photo with camera" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn"
						onclick={onCaptureCamera}
						aria-label="Take photo with camera"
						title={sidebarThin ? undefined : 'Take photo with camera'}
						{...tooltipProps}
					>
						<Icon name="camera" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Camera</span>
					</button>
				{/snippet}
			</Tooltip>
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Canvas actions">
			<Tooltip text="Undo (Ctrl+Z)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn"
						onclick={onUndo}
						disabled={undoCount === 0}
						aria-label="Undo"
						aria-keyshortcuts="Control+Z"
						title={sidebarThin ? undefined : 'Undo (Ctrl+Z)'}
						{...tooltipProps}
					>
						<Icon name="undo" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Undo</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="Ctrl+Z"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Redo (Ctrl+Y)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn"
						onclick={onRedo}
						disabled={redoCount === 0}
						aria-label="Redo"
						aria-keyshortcuts="Control+Y Control+Shift+Z"
						title={sidebarThin ? undefined : 'Redo (Ctrl+Y or Ctrl+Shift+Z)'}
						{...tooltipProps}
					>
						<Icon name="redo" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Redo</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="Ctrl+Y"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Delete selected (Del)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn action-danger"
						onclick={onDeleteSelected}
						disabled={!hasSelection}
						aria-label="Delete selected"
						aria-keyshortcuts="Delete"
						title={sidebarThin ? undefined : 'Delete selected capture and strokes (Del)'}
						{...tooltipProps}
					>
						<Icon name="trash" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Delete</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="Del"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Clear canvas (X)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn action-danger"
						onclick={onRequestClear}
						disabled={!hasContent}
						aria-label="Clear"
						aria-keyshortcuts="X"
						title={sidebarThin ? undefined : 'Clear canvas (X)'}
						{...tooltipProps}
					>
						<Icon name="x-circle" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Clear</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="X"></kbd>
					</button>
				{/snippet}
			</Tooltip>
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group" role="group" aria-label="Canvas view">
			<Tooltip text="Center on content (F)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn"
						onclick={onFitAll}
						disabled={!hasContent}
						aria-label="Center on content"
						aria-keyshortcuts="F"
						title={sidebarThin ? undefined : 'Center on everything (F)'}
						{...tooltipProps}
					>
						<Icon name="crosshair" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Center</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="F"></kbd>
					</button>
				{/snippet}
			</Tooltip>
			<div class="zoom-controls" role="group" aria-label="Zoom controls">
				<Tooltip text="Zoom out (-)" enabled={sidebarThin} tooltipClass="rail-tooltip">
					{#snippet trigger(tooltipProps)}
						<button
							type="button"
							class="zoom-step-btn"
							onclick={onZoomOut}
							disabled={!canZoomOut}
							aria-label="Zoom out"
							aria-keyshortcuts="-"
							title={sidebarThin ? undefined : 'Zoom out (-)'}
							{...tooltipProps}
						>
							<Icon name="zoom-out" size={14} />
						</button>
					{/snippet}
				</Tooltip>
				<Tooltip text="Reset view (0)" enabled={sidebarThin} tooltipClass="rail-tooltip">
					{#snippet trigger(tooltipProps)}
						<button
							type="button"
							class="zoom-btn"
							onclick={onResetView}
							aria-label="{zoomPercent}% reset zoom"
							aria-keyshortcuts="0"
							title={sidebarThin ? undefined : 'Reset view (0)'}
							{...tooltipProps}
						>
							<span class="zoom-value">{zoomPercent}%</span>
							<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="0"></kbd>
						</button>
					{/snippet}
				</Tooltip>
				<Tooltip text="Zoom in (+)" enabled={sidebarThin} tooltipClass="rail-tooltip">
					{#snippet trigger(tooltipProps)}
						<button
							type="button"
							class="zoom-step-btn"
							onclick={onZoomIn}
							disabled={!canZoomIn}
							aria-label="Zoom in"
							aria-keyshortcuts="+ ="
							title={sidebarThin ? undefined : 'Zoom in (+)'}
							{...tooltipProps}
						>
							<Icon name="zoom-in" size={14} />
						</button>
					{/snippet}
				</Tooltip>
			</div>
		</div>

		<div class="rail-divider" aria-hidden="true"></div>

		<div class="rail-group provider-group" role="group" aria-label="OCR model">
			<Tooltip
				text="Global default OCR: {activeModelSummary}{modelCacheSuffix}"
				enabled={sidebarThin}
				tooltipClass="rail-tooltip"
			>
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class={['tool-btn', 'model-trigger', { active: settingsOpen }]}
						onclick={onToggleSettings}
						aria-label={modelAriaLabel}
						aria-expanded={settingsOpen}
						aria-controls="ocr-settings-panel"
						title={sidebarThin
							? undefined
							: `Global default OCR: ${activeModelSummary}${modelCacheSuffix}`}
						{...tooltipProps}
					>
						<span class="model-trigger-icon">
							<Icon name="sliders" />
							{#if activeModelCacheState === 'cached' && sidebarThin}
								<span class="cache-dot corner" aria-hidden="true"></span>
							{/if}
						</span>
						<span class="btn-label model-trigger-label" aria-hidden={sidebarThin || undefined}>
							{activeModelSummary}
						</span>
						{#if activeModelCacheState === 'cached' && !sidebarThin}
							<span class="cache-dot" aria-hidden="true"></span>
						{/if}
					</button>
				{/snippet}
			</Tooltip>
		</div>
	</div>

	<div class="rail-footer">
		<div class="rail-group" role="group" aria-label="Workspace preferences">
			<Tooltip text="Simplified mode" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<a
						class="tool-btn nav-link"
						href={resolve('/simple')}
						aria-label="Simple mode"
						title={sidebarThin ? undefined : 'Switch to Simplified Mode'}
						{...tooltipProps}
					>
						<Icon name="message-square" />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Simple</span>
					</a>
				{/snippet}
			</Tooltip>
			<Tooltip text="Theme: {themeLabel}" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn theme-btn"
						onclick={onCycleTheme}
						aria-label="Theme: {themeLabel}"
						title={sidebarThin ? undefined : `Theme: ${themeLabel} (click to switch)`}
						{...tooltipProps}
					>
						{#if themePref === 'light'}
							<Icon name="sun" />
						{:else if themePref === 'dark'}
							<Icon name="moon" />
						{:else}
							<Icon name="sun-moon" />
						{/if}
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>
							Theme: {themeLabel}
						</span>
					</button>
				{/snippet}
			</Tooltip>
			<Tooltip text="Expand sidebar ([)" enabled={sidebarThin} tooltipClass="rail-tooltip">
				{#snippet trigger(tooltipProps)}
					<button
						type="button"
						class="tool-btn sidebar-toggle"
						onclick={onToggleSidebar}
						aria-label={sidebarThin ? 'Expand sidebar' : 'Collapse sidebar'}
						aria-keyshortcuts="["
						aria-expanded={!sidebarThin}
						title={sidebarThin ? undefined : 'Thin sidebar ([)'}
						{...tooltipProps}
					>
						<Icon name={sidebarThin ? 'panel-left-open' : 'panel-left-close'} />
						<span class="btn-label" aria-hidden={sidebarThin || undefined}>Collapse</span>
						<kbd class="btn-shortcut" aria-hidden="true" data-shortcut="["></kbd>
					</button>
				{/snippet}
			</Tooltip>
		</div>

		<BrandMark thin={sidebarThin} />
	</div>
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
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-3);
		background: transparent;
		flex-shrink: 0;
	}

	.rail-main {
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: var(--md-sys-space-1-5);
		min-inline-size: 0;
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-1);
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
		gap: var(--md-sys-space-0-5);
		flex-shrink: 0;
	}

	.mode-group,
	.size-group {
		background: var(--md-sys-color-surface-container-low);
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-medium);
		padding: var(--md-sys-space-1);
	}

	.rail-divider {
		inline-size: 1px;
		block-size: 1.125rem;
		background: var(--md-sys-color-outline-variant);
		flex-shrink: 0;
	}

	.rail-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		flex-shrink: 0;
	}

	button,
	a.tool-btn {
		border: 1px solid transparent;
		background: transparent;
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-sm);
		font-weight: 500;
		line-height: var(--leading-tight);
		letter-spacing: -0.006em;
		font-variant-numeric: tabular-nums;
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2-5);
		border-radius: var(--md-sys-shape-corner-small);
		cursor: pointer;
		white-space: nowrap;
		text-decoration: none;
		box-sizing: border-box;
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
		gap: var(--md-sys-space-2-5);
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

	.btn-shortcut::after {
		content: attr(data-shortcut);
	}

	.tool-btn.active .btn-shortcut {
		background: transparent;
		border-color: color-mix(in oklch, currentColor 32%, transparent);
		color: currentColor;
		opacity: 0.85;
	}

	button:hover:not(:disabled):not(.active),
	a.tool-btn:hover {
		background: var(--md-sys-state-hover);
	}

	button:active:not(:disabled),
	a.tool-btn:active {
		transform: scale(0.98);
	}

	button.mode-erase:hover:not(:disabled):not(.active) {
		background: var(--md-sys-color-warning-container);
		color: var(--md-sys-color-warning);
	}

	button.mode-capture:hover:not(:disabled):not(.active) {
		background: var(--md-sys-color-secondary-container);
		color: var(--md-sys-color-secondary);
	}

	button.mode-link:hover:not(:disabled):not(.active) {
		background: var(--md-sys-color-tertiary-container);
		color: var(--md-sys-color-tertiary);
	}

	button.mode-link.active {
		background: var(--md-sys-color-tertiary);
		color: var(--md-sys-color-on-tertiary);
	}

	button.action-danger:hover:not(:disabled) {
		background: var(--md-sys-color-error-container);
		color: var(--md-sys-color-error);
	}

	button:disabled {
		opacity: 0.38;
		cursor: not-allowed;
	}

	button.active {
		background: var(--md-sys-color-primary);
		color: var(--md-sys-color-on-primary);
	}

	button.active:hover:not(:disabled) {
		opacity: 0.88;
	}

	button.mode-erase.active {
		background: var(--md-sys-color-warning-container);
		border-color: color-mix(in oklch, var(--md-sys-color-warning) 45%, transparent);
		color: var(--md-sys-color-warning);
	}

	button.mode-erase.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklch, var(--md-sys-color-warning) 70%, transparent);
	}

	button.mode-capture.active {
		background: var(--md-sys-color-secondary-container);
		border-color: color-mix(in oklch, var(--md-sys-color-secondary) 45%, transparent);
		color: var(--md-sys-color-on-secondary-container);
	}

	button.mode-capture.active:hover:not(:disabled) {
		opacity: 1;
		border-color: color-mix(in oklch, var(--md-sys-color-secondary) 70%, transparent);
	}

	button.size-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-inline-size: 28px;
		min-block-size: 28px;
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-2);
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.zoom-controls {
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-0-5);
	}

	.zoom-step-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-inline-size: 28px;
		min-block-size: 28px;
		padding: 0;
		color: var(--md-sys-color-on-surface-variant);
	}

	.model-trigger-icon {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.cache-dot {
		inline-size: 0.4375rem;
		block-size: 0.4375rem;
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-success);
		flex-shrink: 0;
	}

	.cache-dot.corner {
		position: absolute;
		inset-block-start: -0.1875rem;
		inset-inline-end: -0.1875rem;
		box-shadow: 0 0 0 1.5px var(--md-sys-color-surface-dim);
	}

	.model-trigger.active .cache-dot {
		background: var(--md-sys-color-on-primary);
	}

	.model-trigger-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.theme-btn,
	.nav-link {
		color: var(--md-sys-color-on-surface-subtle);
	}

	.nav-link:hover {
		color: var(--md-sys-color-on-surface);
	}

	button.sidebar-toggle {
		display: none;
		color: var(--md-sys-color-on-surface-subtle);
	}

	button.sidebar-toggle:hover:not(:disabled) {
		color: var(--md-sys-color-on-surface);
	}

	.tool-rail :global(.rail-tooltip) {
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
			gap: var(--md-sys-space-1-5);
			padding: 0;
			overflow-x: visible;
		}

		.rail-main.has-overflow-end {
			mask-image: none;
		}

		.rail-group {
			flex-direction: column;
			align-items: stretch;
			gap: var(--md-sys-space-0-5);
		}

		/* Keep identical height & left icon inset in both wide and thin modes */
		.tool-btn {
			min-block-size: 2rem;
			padding-block: var(--md-sys-space-1);
			padding-inline: var(--sidebar-icon-inset);
			border-radius: var(--md-sys-shape-corner-small);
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
			gap: var(--md-sys-space-0-5);
		}

		.size-group .size-btn {
			flex: 1;
			min-inline-size: 24px;
			min-block-size: max(1.75rem, 24px);
			padding: 0;
			text-align: center;
		}

		.zoom-controls {
			display: flex;
			flex-direction: row;
			align-items: center;
			gap: var(--md-sys-space-0-5);
		}

		.zoom-step-btn {
			min-inline-size: 1.75rem;
			min-block-size: 1.75rem;
			flex-shrink: 0;
		}

		.zoom-btn {
			flex: 1;
			min-inline-size: 24px;
			display: flex;
			align-items: center;
			justify-content: space-between;
			min-block-size: 1.75rem;
			padding-block: var(--md-sys-space-1);
			padding-inline: var(--md-sys-space-2);
			font-size: var(--text-xs);
			color: var(--md-sys-color-on-surface-variant);
		}

		.model-trigger:not(.active) {
			background: var(--md-sys-color-surface-container-lowest);
			border-color: var(--md-sys-color-outline);
			border-radius: var(--md-sys-shape-corner-medium);
		}

		.model-trigger:not(.active):hover:not(:disabled) {
			border-color: var(--md-sys-color-outline-strong);
		}

		.rail-divider {
			inline-size: 100%;
			block-size: 1px;
			margin-block: var(--md-sys-space-0-5);
		}

		.rail-footer {
			flex-direction: column;
			align-items: stretch;
			gap: var(--md-sys-space-2);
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
			gap: var(--md-sys-space-0-5);
		}

		.tool-rail.thin .size-group .size-btn {
			flex: none;
			inline-size: 100%;
			min-block-size: max(1.6rem, 24px);
		}

		.tool-rail.thin .zoom-controls {
			display: grid;
			grid-template-columns: repeat(2, 1.5rem);
			justify-content: center;
			gap: var(--md-sys-space-0-5);
		}

		.tool-rail.thin .zoom-step-btn {
			inline-size: 1.5rem;
			min-inline-size: 24px;
			min-block-size: 24px;
		}

		.tool-rail.thin .zoom-btn {
			grid-column: 1 / -1;
			grid-row: 1;
			flex: none;
			justify-content: center;
			padding-inline: 0;
			min-block-size: 24px;
		}

		.tool-rail.thin .zoom-btn .btn-shortcut {
			display: none;
		}

		.tool-rail :global(.rail-tooltip) {
			display: block;
		}
	}
</style>
