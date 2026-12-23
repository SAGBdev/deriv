<script module lang="ts">
	import { createLazyComponent } from '#lib/ui/lazy-component.svelte.ts';

	const ocrSettingsPanel = createLazyComponent(
		() => import('#lib/components/ocr/OcrSettingsPanel.svelte')
	);
	const capturePopover = createLazyComponent(() => import('./CapturePopover.svelte'));
	const chainPopover = createLazyComponent(() => import('./ChainPopover.svelte'));
</script>

<script lang="ts">
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import type { OcrModelOption, OcrModelSelection } from '#lib/ocr/types.ts';
	import type { CanvasController } from '#lib/workspace/canvas-controller.svelte.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';

	interface Props {
		controller: CanvasController;
		ocrSettings: OcrSettingsStore;
		settingsOpen: boolean;
		sidebarThin: boolean;
		singleKeyShortcuts?: boolean;
		width: number;
		activeProviderLabel: string;
		globalModelSummary: string;
		modelOptions: readonly OcrModelOption[];
		onResize: (nextWidth: number) => void;
		onToggleSingleKeyShortcuts?: () => void;
		onCloseSettings: () => void;
		onRequestClearAllData: () => void;
		onLoadError?: (message: string) => void;
	}

	const MIN_WIDTH = 280;
	const MAX_WIDTH = 560;
	const STEP_WIDTH = 40;

	let {
		controller,
		ocrSettings,
		settingsOpen,
		sidebarThin,
		singleKeyShortcuts = true,
		width,
		activeProviderLabel,
		globalModelSummary,
		modelOptions,
		onResize,
		onToggleSingleKeyShortcuts,
		onCloseSettings,
		onRequestClearAllData,
		onLoadError
	}: Props = $props();

	const uid = $props.id();
	const inspectorTabId = `${uid}-tab-inspector`;
	const outlineTabId = `${uid}-tab-outline`;
	const panelId = `${uid}-panel`;

	let outlineExpanded = $state(false);
	let resizing = $state(false);
	let dragStartX = 0;
	let dragStartWidth = 0;

	const stageWidth = $derived(
		controller.viewportWidth || (typeof window !== 'undefined' ? window.innerWidth : 0)
	);
	const stageHeight = $derived(
		controller.viewportHeight || (typeof window !== 'undefined' ? window.innerHeight : 0)
	);

	const captureGroups = $derived(controller.captureGroups);
	const chains = $derived(controller.chains);
	const openCaptures = $derived(captureGroups.filter((g) => g.open && !g.zoomed));
	const openChain = $derived(
		controller.openChainId && controller.zoomedChainId !== controller.openChainId
			? (chains.find((c) => c.id === controller.openChainId) ?? null)
			: null
	);

	const hasActiveContent = $derived(
		settingsOpen || openChain !== null || openCaptures.length > 0 || outlineExpanded
	);

	const canWiden = $derived(width < MAX_WIDTH);
	const canNarrow = $derived(width > MIN_WIDTH);

	$effect(() => {
		if (!settingsOpen || ocrSettingsPanel.Component) return;
		let cancelled = false;
		void ocrSettingsPanel.load().catch(() => {
			if (cancelled) return;
			onCloseSettings();
			onLoadError?.('Could not load OCR settings. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (settingsOpen || outlineExpanded || !openChain || chainPopover.Component) return;
		let cancelled = false;
		void chainPopover.load().catch(() => {
			if (cancelled) return;
			controller.closeChainPopover();
			onLoadError?.('Could not load group inspector. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (
			settingsOpen ||
			outlineExpanded ||
			openChain ||
			openCaptures.length === 0 ||
			capturePopover.Component
		) {
			return;
		}
		let cancelled = false;
		void capturePopover.load().catch(() => {
			if (cancelled) return;
			controller.closePopover();
			onLoadError?.('Could not load capture inspector. Check your connection and try again.');
		});
		return () => {
			cancelled = true;
		};
	});

	function clampWidth(value: number): number {
		return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
	}

	function stepResize(delta: number): void {
		const next = clampWidth(width + delta);
		if (next !== width) {
			onResize(next);
		}
	}

	function startResize(e: PointerEvent) {
		if (e.button !== 0) return;
		resizing = true;
		dragStartX = e.clientX;
		dragStartWidth = width;
		const target = e.currentTarget as HTMLElement;
		try {
			target.setPointerCapture(e.pointerId);
		} catch {
			// Ignore synthetic pointer events without active capture
		}
	}

	function moveResize(e: PointerEvent) {
		if (!resizing) return;
		const delta = dragStartX - e.clientX;
		onResize(clampWidth(dragStartWidth + delta));
	}

	function endResize(e: PointerEvent) {
		if (!resizing) return;
		resizing = false;
		const target = e.currentTarget as HTMLElement;
		try {
			target.releasePointerCapture(e.pointerId);
		} catch {
			// Ignore synthetic pointer events without active capture
		}
	}

	function handleResizeKeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowLeft') {
			e.preventDefault();
			onResize(clampWidth(width + 16));
		} else if (e.key === 'ArrowRight') {
			e.preventDefault();
			onResize(clampWidth(width - 16));
		}
	}

	function formatSnippet(group: CaptureGroup, index: number): string {
		const raw = group.latex.trim();
		if (raw) {
			return raw.length > 36 ? `${raw.slice(0, 36)}…` : raw;
		}
		if (group.isRecognizing) return 'Recognizing…';
		if (group.ocrError) return 'OCR error';
		return `Capture ${index + 1}`;
	}

	function closeAllInspector() {
		outlineExpanded = false;
		if (settingsOpen) {
			onCloseSettings();
		} else if (openChain) {
			controller.closeChainPopover();
		} else if (openCaptures.length > 0) {
			controller.closePopover();
		}
	}
</script>

{#snippet resizeButtons()}
	<button
		type="button"
		class="inspector-resize-btn"
		onclick={() => canWiden && stepResize(STEP_WIDTH)}
		aria-label="Widen inspector"
		aria-disabled={!canWiden}
		title="Widen inspector"
	>
		<Icon name="arrow-left" size={14} />
	</button>
	<button
		type="button"
		class="inspector-resize-btn"
		onclick={() => canNarrow && stepResize(-STEP_WIDTH)}
		aria-label="Narrow inspector"
		aria-disabled={!canNarrow}
		title="Narrow inspector"
	>
		<Icon name="arrow-right" size={14} />
	</button>
{/snippet}

{#if hasActiveContent}
	<aside
		class={['inspector-shell', { resizing }]}
		style:--inspector-width="{width}px"
		aria-label="Workspace inspector"
	>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="resize-handle"
			role="separator"
			aria-orientation="vertical"
			aria-label="Resize inspector panel"
			aria-valuenow={width}
			aria-valuemin={MIN_WIDTH}
			aria-valuemax={MAX_WIDTH}
			tabindex="0"
			onpointerdown={startResize}
			onpointermove={moveResize}
			onpointerup={endResize}
			onpointercancel={endResize}
			onkeydown={handleResizeKeydown}
		></div>

		<div class="inspector-surface">
			{#if settingsOpen}
				{#if ocrSettingsPanel.Component}
					{@const OcrSettingsPanel = ocrSettingsPanel.Component}
					<OcrSettingsPanel
						settings={ocrSettings}
						{sidebarThin}
						{singleKeyShortcuts}
						docked={true}
						headerActions={resizeButtons}
						{onToggleSingleKeyShortcuts}
						onClose={onCloseSettings}
						onProviderChange={() => controller.closePopover()}
						{onRequestClearAllData}
					/>
				{/if}
			{:else}
				<header class="inspector-header">
					<div class="inspector-tabs" role="tablist" aria-label="Inspector views">
						<button
							id={inspectorTabId}
							type="button"
							role="tab"
							aria-selected={!outlineExpanded}
							aria-controls={panelId}
							tabindex={!outlineExpanded ? 0 : -1}
							class={['inspector-tab', { active: !outlineExpanded }]}
							onclick={() => (outlineExpanded = false)}
							onkeydown={(e) =>
								handleRovingKeydown(e, {
									currentIndex: 0,
									count: 2,
									orientation: 'horizontal',
									onSelect: (next) => {
										outlineExpanded = next === 1;
									}
								})}
						>
							{openChain ? 'Group' : 'Inspector'}
						</button>
						<button
							id={outlineTabId}
							type="button"
							role="tab"
							aria-selected={outlineExpanded}
							aria-controls={panelId}
							tabindex={outlineExpanded ? 0 : -1}
							class={['inspector-tab', { active: outlineExpanded }]}
							onclick={() => (outlineExpanded = true)}
							onkeydown={(e) =>
								handleRovingKeydown(e, {
									currentIndex: 1,
									count: 2,
									orientation: 'horizontal',
									onSelect: (next) => {
										outlineExpanded = next === 1;
									}
								})}
						>
							Outline
							{#if captureGroups.length > 0}
								<span class="tab-count">{captureGroups.length}</span>
							{/if}
						</button>
					</div>
					<div class="inspector-header-actions">
						{@render resizeButtons()}
						<button
							type="button"
							class="inspector-close"
							onclick={closeAllInspector}
							aria-label="Close inspector"
							title="Close inspector"
						>
							<Icon name="x" size={14} />
						</button>
					</div>
				</header>

				<div
					id={panelId}
					class="inspector-body"
					role="tabpanel"
					aria-labelledby={outlineExpanded ? outlineTabId : inspectorTabId}
				>
					{#if outlineExpanded}
						{#if chains.length === 0 && captureGroups.length === 0}
							<p class="empty-outline">
								No captures yet. Use Capture mode (<kbd>C</kbd>) or paste an image to start.
							</p>
						{:else}
							{#if chains.length > 0}
								<section class="outline-section" aria-label="Linked groups">
									<h2 class="outline-heading">Linked groups</h2>
									<ul class="outline-list">
										{#each chains as chain, idx (chain.id)}
											<li>
												<button
													type="button"
													class={[
														'outline-item',
														'chain-item',
														{ active: controller.openChainId === chain.id }
													]}
													onclick={() => {
														outlineExpanded = false;
														controller.focusChain(chain.id);
													}}
												>
													<Icon name="link-2" size={13} />
													<span class="outline-label">
														Group {idx + 1} · {chain.orderedIds.length} steps
													</span>
													<Icon name="crosshair" size={12} class="jump-icon" />
												</button>
											</li>
										{/each}
									</ul>
								</section>
							{/if}

							<section class="outline-section" aria-label="Captures">
								<h2 class="outline-heading">Captures</h2>
								<ul class="outline-list">
									{#each captureGroups as group, idx (group.id)}
										<li>
											<button
												type="button"
												class={[
													'outline-item',
													{ active: controller.selectedCaptureSet.has(group.id) }
												]}
												onclick={() => {
													outlineExpanded = false;
													controller.focusCapture(group.id);
												}}
											>
												<Icon name="sigma" size={13} />
												<span class="outline-label">{formatSnippet(group, idx)}</span>
												<Icon name="crosshair" size={12} class="jump-icon" />
											</button>
										</li>
									{/each}
								</ul>
							</section>
						{/if}
					{:else if openChain}
						{#if chainPopover.Component}
							{@const ChainPopover = chainPopover.Component}
							<ChainPopover
								chain={openChain}
								groups={captureGroups}
								camera={controller.camera}
								{stageWidth}
								{stageHeight}
								format={controller.chainFormat}
								zoomed={false}
								docked={true}
								copied={controller.copiedChainId === openChain.id}
								onSetFormat={controller.setChainFormat}
								onLatexChange={controller.updateCaptureLatex}
								onCommentChange={controller.updateCaptureComment}
								onRerunCapture={controller.rerunCaptureGroup}
								onUnlinkCapture={controller.unlinkCapture}
								onCopy={() => void controller.copyChainOutput(openChain)}
								onToggleZoom={() => controller.toggleChainZoom(openChain.id)}
								onClose={controller.closeChainPopover}
							/>
						{/if}
					{:else if openCaptures.length > 0}
						{#if capturePopover.Component}
							{@const CapturePopover = capturePopover.Component}
							<div class="capture-stack">
								{#each openCaptures as group (group.id)}
									<CapturePopover
										{group}
										camera={controller.camera}
										{stageWidth}
										{stageHeight}
										effectiveMode={controller.effectiveMode}
										{activeProviderLabel}
										{globalModelSummary}
										{modelOptions}
										isTransitioning={controller.transitioningCaptureId === group.id}
										docked={true}
										onLatexChange={(latex: string) =>
											controller.updateCaptureLatex(group.id, latex)}
										onChangeModel={(override: OcrModelSelection | null) =>
											controller.setCaptureModelOverride(group, override)}
										onDblClick={(e: MouseEvent) => controller.handlePopoverDblClick(e, group)}
										onRerun={() => controller.rerunCaptureGroup(group)}
										onCopy={() => void controller.copyForLlm(group)}
										onToggleZoom={() => controller.toggleCaptureZoom(group.id)}
										onDelete={() => controller.deleteCaptureGroup(group.id)}
										onClose={() => controller.closePopover(group.id)}
									/>
								{/each}
							</div>
						{/if}
					{/if}
				</div>

				<footer class="inspector-footer">
					<span>
						{captureGroups.length}
						{captureGroups.length === 1 ? 'capture' : 'captures'}
						{#if chains.length > 0}
							· {chains.length} {chains.length === 1 ? 'group' : 'groups'}
						{/if}
					</span>
					<button
						type="button"
						class="footer-link"
						onclick={() => (outlineExpanded = !outlineExpanded)}
					>
						{outlineExpanded ? 'Back to inspector' : 'Browse outline'}
					</button>
				</footer>
			{/if}
		</div>
	</aside>
{:else if captureGroups.length > 0}
	<button
		type="button"
		class="inspector-reopen"
		onclick={() => (outlineExpanded = true)}
		aria-label={`${captureGroups.length} ${captureGroups.length === 1 ? 'capture' : 'captures'}, open inspector outline`}
		title="Browse captures and linked groups"
	>
		<Icon name="sigma" size={14} />
		<span>{captureGroups.length}</span>
	</button>
{/if}

<style>
	.inspector-shell {
		position: fixed;
		inset-inline: var(--space-2);
		inset-block-end: var(--space-2);
		z-index: 28;
		max-block-size: min(56dvh, 460px);
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-sheet-sm);
		border: 1px solid var(--color-border);
		background: var(--color-bg-subtle);
		box-shadow: var(--shadow-popover);
		overflow: hidden;
		user-select: text;
	}

	.resize-handle {
		display: none;
	}

	.inspector-surface {
		flex: 1;
		min-block-size: 0;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.inspector-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		border-block-end: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container-low);
		flex-shrink: 0;
	}

	.inspector-tabs {
		display: inline-flex;
		align-items: center;
		gap: var(--space-0-5);
		padding: var(--space-0-5);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface-container-high);
	}

	.inspector-tab {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		gap: var(--space-1);
		border: 0;
		border-radius: calc(var(--radius-sm) - 2px);
		background: transparent;
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: var(--space-1);
		padding-inline: var(--space-2);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.inspector-tab:hover:not(.active) {
		color: var(--color-fg);
	}

	.inspector-tab.active {
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		box-shadow: 0 1px 2px color-mix(in oklch, var(--color-fg) 8%, transparent);
	}

	.inspector-tab:focus-visible,
	.inspector-resize-btn:focus-visible,
	.inspector-close:focus-visible,
	.outline-item:focus-visible,
	.footer-link:focus-visible,
	.inspector-reopen:focus-visible {
		outline: 2px solid var(--color-focus);
		outline-offset: 1px;
	}

	.tab-count {
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
		font-variant-numeric: tabular-nums;
	}

	.inspector-header-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-0-5);
	}

	.inspector-resize-btn {
		display: none;
		align-items: center;
		justify-content: center;
		inline-size: 26px;
		block-size: 26px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.inspector-resize-btn:hover:not([aria-disabled='true']) {
		background: var(--color-accent-subtle);
		color: var(--color-fg);
	}

	.inspector-resize-btn[aria-disabled='true'] {
		opacity: 0.38;
		cursor: not-allowed;
	}

	.inspector-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 26px;
		block-size: 26px;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
	}

	.inspector-close:hover {
		background: var(--color-accent-subtle);
		color: var(--color-fg);
	}

	.inspector-body {
		flex: 1;
		min-block-size: 0;
		overflow-y: auto;
		padding: var(--md-sys-space-3);
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-3);
	}

	.capture-stack {
		display: flex;
		flex-direction: column;
		gap: var(--space-2-5);
	}

	.outline-section {
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
	}

	.outline-heading {
		margin: 0;
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--color-fg-subtle);
	}

	.outline-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}

	.outline-item {
		inline-size: 100%;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-2);
		border-radius: var(--radius-sm);
		border: 1px solid var(--color-border-subtle);
		background: var(--color-bg);
		color: var(--color-fg);
		font-size: var(--text-xs);
		text-align: start;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.outline-item:hover {
		background: var(--color-accent-subtle);
		border-color: var(--color-border);
	}

	.outline-item.active {
		border-color: var(--color-info);
		background: var(--color-info-subtle);
		color: var(--color-info);
	}

	.outline-item.chain-item.active {
		border-color: var(--color-chain);
		background: var(--color-chain-subtle);
		color: var(--color-chain);
	}

	.outline-label {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--font-mono);
	}

	.outline-item :global(.jump-icon) {
		opacity: 0.5;
		flex-shrink: 0;
	}

	.outline-item:hover :global(.jump-icon) {
		opacity: 1;
	}

	.empty-outline {
		margin: 0;
		font-size: var(--text-xs);
		color: var(--color-fg-muted);
		text-align: center;
		padding: var(--space-4) var(--space-2);
	}

	.inspector-footer {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container-low);
		font-size: var(--text-xs);
		color: var(--color-fg-subtle);
		font-variant-numeric: tabular-nums;
	}

	.footer-link {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 0;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--color-fg-muted);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: 0;
		padding-inline: var(--space-1);
		cursor: pointer;
	}

	.footer-link:hover {
		color: var(--color-fg);
		text-decoration: underline;
	}

	.inspector-reopen {
		position: fixed;
		inset-block-end: var(--space-3-5);
		inset-inline-end: var(--space-3-5);
		z-index: 22;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1-5);
		padding-block: var(--space-1-5);
		padding-inline: var(--space-2-5);
		border-radius: var(--radius-pill);
		border: 1px solid var(--color-border);
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-size: var(--text-xs);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		box-shadow: var(--shadow-popover);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.inspector-reopen:hover {
		background: var(--color-accent-subtle);
		border-color: var(--color-border-strong);
	}

	@media (min-width: 48rem) {
		.inspector-shell {
			position: relative;
			inset: auto;
			z-index: 12;
			flex-shrink: 0;
			inline-size: var(--inspector-width, var(--inspector-width-default));
			max-block-size: none;
			block-size: calc(100dvh - 24px);
			margin-block: 12px;
			margin-inline-end: 12px;
			border-radius: var(--md-sys-shape-corner-large);
			border: 1px solid var(--md-sys-color-outline-variant);
			background: var(--md-sys-color-surface-container-lowest);
			box-shadow: var(--md-sys-elevation-level2);
			overflow: visible;
		}

		.inspector-surface {
			border-radius: var(--md-sys-shape-corner-large);
		}

		.resize-handle {
			display: block;
			position: absolute;
			inset-block: 14px;
			inset-inline-start: -12px;
			inline-size: 24px;
			cursor: col-resize;
			z-index: 20;
			border-radius: var(--radius-pill);
			background: transparent;
			transition: background-color var(--motion) ease;
		}

		.resize-handle::before {
			content: '';
			position: absolute;
			inset-block: 0;
			inset-inline-start: 50%;
			transform: translateX(-50%);
			inline-size: 3px;
			border-radius: var(--radius-pill);
			background: transparent;
			transition: background-color var(--motion) ease;
		}

		.resize-handle:hover::before {
			background: var(--color-border-control);
		}

		.resize-handle:focus-visible::before,
		.inspector-shell.resizing .resize-handle::before {
			background: var(--color-focus);
		}

		.resize-handle:focus-visible {
			outline: 2px solid var(--color-focus);
			outline-offset: -2px;
			box-shadow: 0 0 0 2px var(--color-bg);
		}

		.inspector-resize-btn {
			display: inline-flex;
		}

		.inspector-reopen {
			inset-block-start: var(--space-4);
			inset-block-end: auto;
			inset-inline-end: var(--space-4);
		}
	}
</style>
