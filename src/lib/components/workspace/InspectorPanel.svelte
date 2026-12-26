<script module lang="ts">
	import { createLazyComponent } from '#lib/ui/lazy-component.svelte.ts';

	const ocrSettingsPanel = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('#lib/components/ocr/OcrSettingsPanel.svelte')
			: Promise.reject(new Error('OcrSettingsPanel is client-only'))
	);
	const capturePopover = createLazyComponent(() =>
		!import.meta.env.SSR
			? import('./CapturePopover.svelte')
			: Promise.reject(new Error('CapturePopover is client-only'))
	);
</script>

<script lang="ts">
	import { focusTarget, useFocusRegistry } from '#lib/a11y/focus-registry.ts';
	import { restoreFocusAfterTick } from '#lib/a11y/focus.ts';
	import Icon from '#lib/components/ui/Icon.svelte';
	import { handleRovingKeydown } from '#lib/components/ui/roving.ts';
	import { cleanLatexOutput } from '#lib/latex/format.ts';
	import type { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';
	import type { CaptureGroup } from '#lib/workspace/types.ts';
	import { createCapturePopoverActions, type InspectorController } from './contracts.ts';

	interface Props {
		controller: InspectorController;
		ocrSettings: OcrSettingsStore;
		settingsOpen: boolean;
		singleKeyShortcuts?: boolean;
		width: number;
		onResize: (nextWidth: number) => void;
		onToggleSingleKeyShortcuts?: () => void;
		onCloseSettings: () => void;
		onRequestClearAllData: () => void;
	}

	const MIN_WIDTH = 280;
	const MAX_WIDTH = 560;
	const STEP_WIDTH = 40;

	let {
		controller,
		ocrSettings,
		settingsOpen,
		singleKeyShortcuts = true,
		width,
		onResize,
		onToggleSingleKeyShortcuts,
		onCloseSettings,
		onRequestClearAllData
	}: Props = $props();

	const uid = $props.id();
	const inspectorTabId = `${uid}-tab-inspector`;
	const outlineTabId = `${uid}-tab-outline`;
	const panelId = `${uid}-panel`;
	const focusRegistry = useFocusRegistry();

	let outlineExpanded = $state(false);
	let resizing = $state(false);
	let allCopied = $state(false);
	let allCopiedTimer: ReturnType<typeof setTimeout> | null = null;
	let dragStartX = 0;
	let dragStartWidth = 0;

	const ocrContext = $derived({
		activeProviderLabel: ocrSettings.activeProviderLabel,
		globalModelSummary: ocrSettings.activeModelSummary,
		modelOptions: ocrSettings.modelOptions
	});

	const images = $derived(controller.images);
	const captureGroups = $derived(controller.captureGroups);
	const outlineItemCount = $derived(captureGroups.length + images.length);
	const captureIndexById = $derived(new Map(captureGroups.map((g, idx) => [g.id, idx + 1])));
	const openCaptures = $derived(captureGroups.filter((g) => controller.openCaptureSet.has(g.id)));
	const readyOpenCount = $derived(
		openCaptures.filter(
			(g) =>
				!g.isRecognizing &&
				!g.ocrError &&
				g.latex.trim().length > 0 &&
				cleanLatexOutput(g.latex).length > 0
		).length
	);

	const hasInspectorTarget = $derived(openCaptures.length > 0);
	const copyAllAriaLabel = $derived(
		allCopied
			? `Copied ${readyOpenCount} ${readyOpenCount === 1 ? 'equation' : 'equations'}`
			: `Copy all (${readyOpenCount})`
	);
	const hasActiveContent = $derived(settingsOpen || hasInspectorTarget || outlineExpanded);

	const canWiden = $derived(width < MAX_WIDTH);
	const canNarrow = $derived(width > MIN_WIDTH);

	$effect(() => {
		if (!settingsOpen || ocrSettingsPanel.Component) return;
		let cancelled = false;
		void ocrSettingsPanel.load().catch(() => {
			if (cancelled) return;
			onCloseSettings();
			toastStore.show('Could not load OCR settings. Check your connection and try again.', {
				tone: 'error'
			});
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (settingsOpen || outlineExpanded || openCaptures.length === 0 || capturePopover.Component) {
			return;
		}
		let cancelled = false;
		void capturePopover.load().catch(() => {
			if (cancelled) return;
			controller.closePopover();
			toastStore.show('Could not load capture inspector. Check your connection and try again.', {
				tone: 'error'
			});
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		return () => {
			clearAllCopiedTimer();
		};
	});

	function clearAllCopiedTimer() {
		if (allCopiedTimer !== null) {
			clearTimeout(allCopiedTimer);
			allCopiedTimer = null;
		}
	}

	function setAllCopiedFeedback() {
		clearAllCopiedTimer();
		allCopied = true;
		allCopiedTimer = setTimeout(() => {
			allCopiedTimer = null;
			allCopied = false;
		}, 1500);
	}

	async function handleCopyAll() {
		const count = readyOpenCount;
		if (count < 1) return;
		let ok: boolean;
		try {
			ok = await controller.copyAllForLlm();
		} catch {
			ok = false;
		}
		if (ok) {
			setAllCopiedFeedback();
			toastStore.show(`Copied ${count} ${count === 1 ? 'equation' : 'equations'} to clipboard.`);
		} else {
			toastStore.show('Could not copy to clipboard.', { tone: 'error' });
		}
	}

	function handleReorderCapture(
		captureId: string,
		direction: 'up' | 'down',
		source: 'button' | 'keyboard'
	) {
		const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const moved = controller.reorderCapture(captureId, direction);
		if (!moved) return;
		const primary = direction === 'up' ? 'capture-move-up' : 'capture-move-down';
		const fallback = direction === 'up' ? 'capture-move-down' : 'capture-move-up';
		const candidates =
			source === 'keyboard'
				? [activeEl, focusTarget(primary, captureId), focusTarget(fallback, captureId)]
				: [focusTarget(primary, captureId), focusTarget(fallback, captureId)];
		void restoreFocusAfterTick(candidates, { registry: focusRegistry });
	}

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
		} else if (openCaptures.length > 0) {
			controller.closePopover();
		}
		void restoreFocusAfterTick(
			[
				focusTarget('inspector-reopen'),
				focusTarget('workspace-canvas'),
				focusTarget('workspace-main')
			],
			{ registry: focusRegistry }
		);
	}

	function reopenInspector() {
		outlineExpanded = true;
		void restoreFocusAfterTick(
			[
				focusTarget('inspector-outline-tab'),
				focusTarget('inspector-tab-active'),
				focusTarget('inspector-tab')
			],
			{ registry: focusRegistry }
		);
	}

	function restoreAfterDockedClose() {
		void restoreFocusAfterTick(
			[
				focusTarget('inspector-reopen'),
				focusTarget('inspector-tab-active'),
				focusTarget('workspace-canvas'),
				focusTarget('workspace-main')
			],
			{ registry: focusRegistry }
		);
	}

	function handleCloseDockedCapture(id: string) {
		controller.closePopover(id);
		restoreAfterDockedClose();
	}

	function handleFocusImage(id: string) {
		outlineExpanded = false;
		controller.focusImage(id);
		void restoreFocusAfterTick(
			[
				focusTarget('image-drag-handle', id),
				focusTarget('inspector-reopen'),
				focusTarget('workspace-canvas'),
				focusTarget('workspace-main')
			],
			{ registry: focusRegistry }
		);
	}

	const reopenAriaLabel = $derived.by(() => {
		if (captureGroups.length > 0 && images.length > 0) {
			const capturePart = `${captureGroups.length} ${captureGroups.length === 1 ? 'capture' : 'captures'}`;
			const imagePart = `${images.length} ${images.length === 1 ? 'image' : 'images'}`;
			return `${outlineItemCount} items (${capturePart}, ${imagePart}), open inspector outline`;
		}
		if (captureGroups.length > 0) {
			return `${captureGroups.length} ${captureGroups.length === 1 ? 'capture' : 'captures'}, open inspector outline`;
		}
		return `${images.length} ${images.length === 1 ? 'image' : 'images'}, open inspector outline`;
	});
</script>

{#snippet resizeButtons()}
	<button
		type="button"
		class="ui-btn-icon ui-btn-icon-sm inspector-resize-btn"
		onclick={() => canWiden && stepResize(STEP_WIDTH)}
		aria-label="Widen inspector"
		aria-disabled={!canWiden}
		title="Widen inspector"
	>
		<Icon name="arrow-left" size={14} />
	</button>
	<button
		type="button"
		class="ui-btn-icon ui-btn-icon-sm inspector-resize-btn"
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
						scopeHint="Global default for new captures. You can override individual captures from the inspector."
						headerActions={resizeButtons}
						onClose={onCloseSettings}
						onProviderChange={() => controller.closePopover()}
					>
						{#snippet extraSections()}
							{#if onToggleSingleKeyShortcuts}
								<section class="shortcuts-section" aria-labelledby="keyboard-shortcuts-heading">
									<div class="shortcut-row">
										<div class="shortcut-copy">
											<span id="keyboard-shortcuts-heading" class="shortcut-label">
												Single-key shortcuts
											</span>
											<p class="ui-hint">
												Allow unmodified keys (<kbd>W</kbd>, <kbd>E</kbd>, <kbd>C</kbd>,
												<kbd>S</kbd>,
												<kbd>X</kbd>) on the canvas. <kbd>Ctrl+Z</kbd> and <kbd>Del</kbd> stay enabled.
											</p>
										</div>
										<button
											type="button"
											role="switch"
											aria-checked={singleKeyShortcuts}
											aria-labelledby="keyboard-shortcuts-heading"
											class={['toggle-switch', { on: singleKeyShortcuts }]}
											onclick={onToggleSingleKeyShortcuts}
										>
											<span class="toggle-thumb" aria-hidden="true"></span>
										</button>
									</div>
								</section>
							{/if}
						{/snippet}
						{#snippet footer()}
							<div class="ui-row">
								<p class="settings-note">
									All canvas data, screenshots (10 MB cap), and settings stay in this browser.
								</p>
								<button
									type="button"
									class="ui-btn ui-btn-sm ui-btn-danger clear-all-btn"
									onclick={onRequestClearAllData}
									aria-label="Clear all data"
								>
									<Icon name="trash-2" size={14} />
									<span>Clear all data</span>
								</button>
							</div>
						{/snippet}
					</OcrSettingsPanel>
				{/if}
			{:else}
				<header class="ui-panel-header inspector-header">
					<div class="inspector-tabs" role="tablist" aria-label="Inspector views">
						{#if hasInspectorTarget}
							<button
								id={inspectorTabId}
								type="button"
								role="tab"
								aria-selected={!outlineExpanded}
								aria-controls={panelId}
								tabindex={!outlineExpanded ? 0 : -1}
								class={['inspector-tab', { active: !outlineExpanded }]}
								{@attach focusRegistry?.attach(
									!outlineExpanded ? ['inspector-tab', 'inspector-tab-active'] : 'inspector-tab'
								)}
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
								Inspector
							</button>
						{/if}
						<button
							id={outlineTabId}
							type="button"
							role="tab"
							aria-selected={!hasInspectorTarget || outlineExpanded}
							aria-controls={panelId}
							tabindex={!hasInspectorTarget || outlineExpanded ? 0 : -1}
							class={['inspector-tab', { active: !hasInspectorTarget || outlineExpanded }]}
							{@attach focusRegistry?.attach(
								!hasInspectorTarget || outlineExpanded
									? ['inspector-outline-tab', 'inspector-tab', 'inspector-tab-active']
									: ['inspector-outline-tab', 'inspector-tab']
							)}
							onclick={() => (outlineExpanded = true)}
							onkeydown={(e) => {
								if (!hasInspectorTarget) return;
								handleRovingKeydown(e, {
									currentIndex: 1,
									count: 2,
									orientation: 'horizontal',
									onSelect: (next) => {
										outlineExpanded = next === 1;
									}
								});
							}}
						>
							Outline
							{#if outlineItemCount > 0}
								<span class="tab-count">{outlineItemCount}</span>
							{/if}
						</button>
					</div>
					<div class="inspector-header-actions">
						{#if !outlineExpanded && openCaptures.length > 0}
							<button
								type="button"
								class={['ui-btn-icon', 'ui-btn-icon-sm', 'copy-all-btn', { copied: allCopied }]}
								onclick={() => void handleCopyAll()}
								disabled={readyOpenCount < 1}
								aria-label={copyAllAriaLabel}
								title={allCopied ? 'Copied!' : `Copy all (${readyOpenCount}) for LLM`}
							>
								<Icon name={allCopied ? 'check' : 'copy'} size={14} />
								<span class="copy-all-count" aria-hidden="true">{readyOpenCount}</span>
							</button>
						{/if}
						{@render resizeButtons()}
						<button
							type="button"
							class="ui-btn-icon ui-btn-icon-sm inspector-close"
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
						{#if captureGroups.length === 0 && images.length === 0}
							<p class="empty-outline">
								No captures or images yet. Use Capture mode (<kbd>C</kbd>) or paste an image to
								start.
							</p>
						{:else}
							{#if captureGroups.length > 0}
								<section class="outline-section" aria-label="Captures">
									<h2 class="ui-label outline-heading">Captures</h2>
									<ul class="outline-list">
										{#each captureGroups as group, idx (group.id)}
											<li>
												<button
													type="button"
													class={[
														'outline-item',
														{ active: controller.selectedCaptureSet.has(group.id) }
													]}
													aria-current={controller.selectedCaptureSet.has(group.id)
														? 'true'
														: undefined}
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

							{#if images.length > 0}
								<section class="outline-section" aria-label="Images">
									<h2 class="ui-label outline-heading">Images</h2>
									<ul class="outline-list">
										{#each images as image, idx (image.id)}
											<li>
												<button
													type="button"
													class={[
														'outline-item',
														{ active: controller.selectedImageSet.has(image.id) }
													]}
													aria-current={controller.selectedImageSet.has(image.id)
														? 'true'
														: undefined}
													onclick={() => handleFocusImage(image.id)}
												>
													<Icon name="image-plus" size={13} />
													<span class="outline-label">
														Image {idx + 1} · {Math.round(image.rect.width)}×{Math.round(
															image.rect.height
														)}
													</span>
													<Icon name="crosshair" size={12} class="jump-icon" />
												</button>
											</li>
										{/each}
									</ul>
								</section>
							{/if}
						{/if}
					{:else if openCaptures.length > 0}
						{#if capturePopover.Component}
							{@const CapturePopover = capturePopover.Component}
							<div class="capture-stack">
								{#each openCaptures as group, idx (group.id)}
									<CapturePopover
										{group}
										captureIndex={captureIndexById.get(group.id)}
										ocr={ocrContext}
										copied={controller.copiedCaptureId === group.id}
										reorder={{
											isFirst: idx === 0,
											isLast: idx === openCaptures.length - 1,
											onMove: (direction: 'up' | 'down', source: 'button' | 'keyboard') =>
												handleReorderCapture(group.id, direction, source)
										}}
										actions={{
											...createCapturePopoverActions(controller, group),
											onClose: () => handleCloseDockedCapture(group.id)
										}}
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
						{#if images.length > 0}
							· {images.length} {images.length === 1 ? 'image' : 'images'}
						{/if}
					</span>
					{#if hasInspectorTarget}
						<button
							type="button"
							class="footer-link"
							onclick={() => (outlineExpanded = !outlineExpanded)}
						>
							{outlineExpanded ? 'Back to inspector' : 'Browse outline'}
						</button>
					{/if}
				</footer>
			{/if}
		</div>
	</aside>
{:else if outlineItemCount > 0}
	<button
		type="button"
		class="ui-btn ui-btn-sm inspector-reopen"
		{@attach focusRegistry?.attach('inspector-reopen')}
		onclick={reopenInspector}
		aria-label={reopenAriaLabel}
		title="Browse captures and images"
	>
		<Icon name={captureGroups.length > 0 ? 'sigma' : 'image-plus'} size={14} />
		<span>{outlineItemCount}</span>
	</button>
{/if}

<style>
	.inspector-shell {
		position: fixed;
		inset-inline: var(--md-sys-space-2);
		inset-block-end: var(--md-sys-space-2);
		z-index: var(--z-overlay);
		max-block-size: min(56dvh, 460px);
		display: flex;
		flex-direction: column;
		border-radius: var(--md-sys-shape-corner-large);
		border: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container);
		box-shadow: var(--md-sys-elevation-level2);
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
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-2-5);
		border-block-end: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container-low);
		flex-shrink: 0;
	}

	.inspector-tabs {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-0-5);
		padding: var(--md-sys-space-0-5);
		border-radius: var(--md-sys-shape-corner-small);
		background: var(--md-sys-color-surface-container-high);
	}

	.inspector-tab {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		gap: var(--md-sys-space-1);
		border: 0;
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-1-5);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.inspector-tab:hover:not(.active) {
		color: var(--md-sys-color-on-surface);
	}

	.inspector-tab.active {
		background: var(--md-sys-color-surface-container);
		color: var(--md-sys-color-on-surface);
		box-shadow: 0 1px 2px color-mix(in oklch, var(--md-sys-color-on-surface) 8%, transparent);
	}

	.tab-count {
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
		font-variant-numeric: tabular-nums;
	}

	.inspector-header-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--md-sys-space-0-5);
		flex-shrink: 0;
	}

	.copy-all-btn {
		inline-size: auto;
		min-inline-size: 1.625rem;
		padding-inline: var(--md-sys-space-1);
		gap: var(--md-sys-space-0-5);
		border: 0;
	}

	.copy-all-btn:hover:not(:disabled) {
		background: var(--md-sys-color-primary-container);
	}

	.copy-all-btn.copied {
		color: var(--md-sys-color-success);
		background: var(--md-sys-color-success-container);
	}

	.copy-all-count {
		font-size: var(--text-xs);
		font-weight: 500;
		font-variant-numeric: tabular-nums;
		line-height: 1;
	}

	.inspector-resize-btn {
		display: none;
		border: 0;
	}

	.inspector-resize-btn:hover:not([aria-disabled='true']) {
		background: var(--md-sys-color-primary-container);
	}

	.inspector-close {
		border: 0;
	}

	.inspector-close:hover {
		background: var(--md-sys-color-primary-container);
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
		gap: var(--md-sys-space-2-5);
	}

	.outline-section {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1-5);
	}

	.outline-heading {
		margin: 0;
	}

	.outline-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
	}

	.outline-item {
		inline-size: 100%;
		display: flex;
		align-items: center;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-1-5);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-small);
		border: 1px solid var(--md-sys-color-outline);
		background: var(--md-sys-color-surface);
		color: var(--md-sys-color-on-surface);
		font-size: var(--text-xs);
		text-align: start;
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.outline-item:hover {
		background: var(--md-sys-color-primary-container);
		border-color: var(--md-sys-color-outline-strong);
	}

	.outline-item.active {
		border-color: var(--md-sys-color-secondary);
		background: var(--md-sys-color-secondary-container);
		color: var(--md-sys-color-secondary);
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
		color: var(--md-sys-color-on-surface-variant);
		text-align: center;
		padding: var(--md-sys-space-4) var(--md-sys-space-2);
	}

	.inspector-footer {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--md-sys-space-2);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-3);
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		background: var(--md-sys-color-surface-container-low);
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
		font-variant-numeric: tabular-nums;
	}

	.footer-link {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		border: 0;
		border-radius: var(--md-sys-shape-corner-extra-small);
		background: transparent;
		color: var(--md-sys-color-on-surface-variant);
		font-size: var(--text-xs);
		font-weight: 500;
		padding-block: 0;
		padding-inline: var(--md-sys-space-1);
		cursor: pointer;
	}

	.footer-link:hover {
		color: var(--md-sys-color-on-surface);
		text-decoration: underline;
	}

	.inspector-reopen {
		position: fixed;
		inset-block-end: var(--md-sys-space-3-5);
		inset-inline-end: var(--md-sys-space-3-5);
		z-index: var(--z-chrome);
		padding-block: var(--md-sys-space-1-5);
		background: var(--md-sys-color-surface-container);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		box-shadow: var(--md-sys-elevation-level2);
	}

	.inspector-reopen:hover {
		background: var(--md-sys-color-primary-container);
	}

	.shortcuts-section {
		border-block-start: 1px solid var(--md-sys-color-outline-variant);
		padding-block-start: var(--md-sys-space-3);
	}

	.shortcut-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--md-sys-space-3);
	}

	.shortcut-copy {
		display: flex;
		flex-direction: column;
		gap: var(--md-sys-space-1);
		min-inline-size: 0;
	}

	.shortcut-label {
		font-size: var(--text-sm);
		font-weight: 500;
		color: var(--md-sys-color-on-surface);
	}

	.toggle-switch {
		position: relative;
		flex-shrink: 0;
		inline-size: max(2.25rem, 36px);
		block-size: max(1.5rem, 24px);
		padding: 2px;
		border: 1px solid var(--md-sys-color-outline);
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-surface-container-high);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		transition:
			background-color var(--motion) ease,
			border-color var(--motion) ease;
	}

	.toggle-switch:hover:not(.on) {
		border-color: var(--md-sys-color-outline-strong);
	}

	.toggle-switch.on {
		background: var(--md-sys-color-primary);
		border-color: var(--md-sys-color-primary);
	}

	.toggle-thumb {
		inline-size: 0.9375rem;
		block-size: 0.9375rem;
		border-radius: var(--md-sys-shape-corner-full);
		background: var(--md-sys-color-on-surface-subtle);
		transform: translateX(0);
		transition: transform var(--motion) ease;
	}

	.toggle-switch.on .toggle-thumb {
		background: var(--md-sys-color-on-primary);
		transform: translateX(0.875rem);
	}

	.settings-note {
		flex: 1;
		margin: 0;
		font-size: var(--text-xs);
		line-height: 1.4;
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
		padding-block: var(--md-sys-space-2);
		padding-inline: var(--md-sys-space-2-5);
		border-radius: var(--md-sys-shape-corner-small);
	}

	.clear-all-btn {
		padding-block: var(--md-sys-space-1-5);
		flex-shrink: 0;
	}

	.clear-all-btn:not(:hover:not(:disabled)) {
		color: var(--md-sys-color-on-surface-variant);
		background: var(--md-sys-color-surface-container-high);
	}

	@media (min-width: 48rem) {
		.inspector-shell {
			position: relative;
			inset: auto;
			z-index: var(--z-inspector);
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
			touch-action: none;
			z-index: var(--z-chrome);
			border-radius: var(--md-sys-shape-corner-full);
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
			border-radius: var(--md-sys-shape-corner-full);
			background: transparent;
			transition: background-color var(--motion) ease;
		}

		.resize-handle:hover::before {
			background: var(--md-sys-color-outline);
		}

		.resize-handle:focus-visible::before,
		.inspector-shell.resizing .resize-handle::before {
			background: var(--md-sys-color-primary);
		}

		.resize-handle:focus-visible {
			outline: 2px solid var(--md-sys-color-primary);
			outline-offset: -2px;
			box-shadow: 0 0 0 2px var(--md-sys-color-surface);
		}

		.inspector-resize-btn {
			display: inline-flex;
		}

		.inspector-reopen {
			inset-block-start: var(--md-sys-space-4);
			inset-block-end: auto;
			inset-inline-end: var(--md-sys-space-4);
		}
	}
</style>
