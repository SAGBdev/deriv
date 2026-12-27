<script module lang="ts">
	import { createLazyComponent, loadLazyWhen } from '#lib/ui/lazy-component.svelte.ts';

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
	import type { OcrContext } from '#lib/ocr/runtime.svelte.ts';
	import { toastStore } from '#lib/ui/toast.svelte.ts';
	import { createCapturePopoverActions, type InspectorController } from './contracts.ts';
	import InspectorOutline from './InspectorOutline.svelte';
	import InspectorResizeHandle from './InspectorResizeHandle.svelte';
	import WorkspaceSettingsView from './WorkspaceSettingsView.svelte';

	interface Props {
		controller: InspectorController;
		ocr: OcrContext;
		settingsOpen: boolean;
		singleKeyShortcuts?: boolean;
		width: number;
		onResize: (nextWidth: number) => void;
		onToggleSingleKeyShortcuts?: () => void;
		onCloseSettings: () => void;
		onRequestClearAllData: () => void;
	}

	let {
		controller,
		ocr,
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

	const ocrContext = $derived({
		activeProviderLabel: ocr.settings.activeProviderLabel,
		globalModelSummary: ocr.settings.activeModelSummary,
		modelOptions: ocr.modelOptions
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

	loadLazyWhen(
		ocrSettingsPanel,
		() => settingsOpen,
		() => onCloseSettings(),
		'Could not load OCR settings. Check your connection and try again.'
	);

	loadLazyWhen(
		capturePopover,
		() => !settingsOpen && !outlineExpanded && openCaptures.length > 0,
		() => controller.closePopover(),
		'Could not load capture inspector. Check your connection and try again.'
	);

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

	function handleFocusCapture(id: string) {
		outlineExpanded = false;
		controller.focusCapture(id);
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
	<InspectorResizeHandle mode="buttons" {width} {onResize} />
{/snippet}

{#if hasActiveContent}
	<aside
		class={['inspector-shell', { resizing }]}
		style:--inspector-width="{width}px"
		aria-label="Workspace inspector"
	>
		<InspectorResizeHandle {width} bind:resizing {onResize} />

		<div class="inspector-surface">
			{#if settingsOpen}
				{#if ocrSettingsPanel.Component}
					<WorkspaceSettingsView
						panel={ocrSettingsPanel.Component}
						ocrSettings={ocr.settings}
						ocrCache={ocr.cache}
						onFlushCache={() => ocr.runtime.flushCache()}
						{singleKeyShortcuts}
						headerActions={resizeButtons}
						onClose={onCloseSettings}
						onProviderChange={() => controller.closePopover()}
						{onToggleSingleKeyShortcuts}
						{onRequestClearAllData}
					/>
				{/if}
			{:else}
				<header class="ui-panel-header inspector-header">
					<div class="ui-segmented inspector-tabs" role="tablist" aria-label="Inspector views">
						{#if hasInspectorTarget}
							<button
								id={inspectorTabId}
								type="button"
								role="tab"
								aria-selected={!outlineExpanded}
								aria-controls={panelId}
								tabindex={!outlineExpanded ? 0 : -1}
								class={['ui-segmented-btn', 'inspector-tab', { active: !outlineExpanded }]}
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
							class={[
								'ui-segmented-btn',
								'inspector-tab',
								{ active: !hasInspectorTarget || outlineExpanded }
							]}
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
						<InspectorOutline
							{captureGroups}
							{images}
							selectedCaptureSet={controller.selectedCaptureSet}
							selectedImageSet={controller.selectedImageSet}
							onFocusCapture={handleFocusCapture}
							onFocusImage={handleFocusImage}
						/>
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
	}

	.inspector-tab {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 24px;
		min-inline-size: 24px;
		gap: var(--md-sys-space-1);
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-1-5);
	}

	.tab-count {
		font-size: var(--text-xs);
		color: var(--md-sys-color-on-surface-subtle);
		font-variant-numeric: tabular-nums;
	}

	.inspector-tab.active .tab-count {
		color: var(--md-sys-color-on-primary);
		opacity: 0.78;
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
		inset-block-end: var(--md-sys-space-5);
		inset-inline-end: var(--md-sys-space-5);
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

	@media (min-width: 48rem) {
		.inspector-shell {
			position: relative;
			inset: auto;
			z-index: var(--z-inspector);
			flex-shrink: 0;
			inline-size: var(--inspector-width, var(--inspector-width-default));
			max-block-size: none;
			block-size: calc(100dvh - var(--md-sys-space-6));
			margin-block: var(--md-sys-space-3);
			margin-inline-end: var(--md-sys-space-3);
			border-radius: var(--md-sys-shape-corner-large);
			border: 1px solid var(--md-sys-color-outline-variant);
			background: var(--md-sys-color-surface-container-lowest);
			box-shadow: var(--md-sys-elevation-level2);
			overflow: visible;
		}

		.inspector-surface {
			border-radius: var(--md-sys-shape-corner-large);
		}

		.inspector-reopen {
			inset-block-start: var(--md-sys-space-6);
			inset-block-end: auto;
			inset-inline-end: var(--md-sys-space-6);
		}
	}
</style>
