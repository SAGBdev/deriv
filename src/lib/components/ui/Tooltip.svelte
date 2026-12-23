<script module lang="ts">
	export interface TooltipTriggerProps {
		'aria-describedby': string | undefined;
		onpointerenter: (e: PointerEvent) => void;
		onpointerleave: () => void;
		onfocus: (e: FocusEvent) => void;
		onblur: () => void;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		text: string;
		enabled?: boolean;
		placement?: 'right' | 'top' | 'bottom';
		closeDelayMs?: number;
		tooltipClass?: string;
		trigger: Snippet<[TooltipTriggerProps]>;
	}

	let {
		text,
		enabled = true,
		placement = 'right',
		closeDelayMs = 120,
		tooltipClass = '',
		trigger
	}: Props = $props();

	const tooltipId = $props.id();

	let visible = $state(false);
	let dismissed = $state(false);
	let coords = $state<{ x: number; y: number }>({ x: 0, y: 0 });
	let closeTimer: ReturnType<typeof setTimeout> | null = null;

	function clearCloseTimer() {
		if (closeTimer !== null) {
			clearTimeout(closeTimer);
			closeTimer = null;
		}
	}

	function updatePosition(target: EventTarget | null) {
		if (!(target instanceof HTMLElement)) return;
		const rect = target.getBoundingClientRect();
		if (placement === 'right') {
			coords = { x: rect.right + 8, y: rect.top + rect.height / 2 };
		} else if (placement === 'top') {
			coords = { x: rect.left + rect.width / 2, y: rect.top - 8 };
		} else {
			coords = { x: rect.left + rect.width / 2, y: rect.bottom + 8 };
		}
	}

	function openFromTrigger(target: EventTarget | null) {
		if (!enabled || !text) return;
		clearCloseTimer();
		dismissed = false;
		updatePosition(target);
		visible = true;
	}

	function scheduleClose() {
		clearCloseTimer();
		closeTimer = setTimeout(() => {
			visible = false;
			dismissed = false;
			closeTimer = null;
		}, closeDelayMs);
	}

	function closeImmediately() {
		clearCloseTimer();
		visible = false;
		dismissed = false;
	}

	$effect(() => {
		if (!enabled) {
			closeImmediately();
		}
	});

	$effect(() => {
		if (!visible) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				clearCloseTimer();
				visible = false;
				dismissed = true;
			}
		};
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown, true);
		};
	});

	$effect(() => {
		return () => {
			clearCloseTimer();
		};
	});

	function attachPopover(el: HTMLElement) {
		try {
			el.showPopover();
		} catch {
			// Fallback if Popover API is unavailable or already open
		}
		return () => {
			try {
				el.hidePopover();
			} catch {
				// Ignore if already hidden
			}
		};
	}

	const triggerProps: TooltipTriggerProps = {
		get 'aria-describedby'() {
			return enabled && visible && !dismissed ? tooltipId : undefined;
		},
		onpointerenter: (e: PointerEvent) => {
			openFromTrigger(e.currentTarget);
		},
		onpointerleave: () => {
			scheduleClose();
		},
		onfocus: (e: FocusEvent) => {
			openFromTrigger(e.currentTarget);
		},
		onblur: () => {
			closeImmediately();
		}
	};
</script>

{@render trigger(triggerProps)}

{#if enabled && visible && !dismissed && text}
	<div
		id={tooltipId}
		role="tooltip"
		popover="manual"
		{@attach attachPopover}
		class={['ui-tooltip', `placement-${placement}`, tooltipClass]}
		style:inset-inline-start="{coords.x}px"
		style:inset-block-start="{coords.y}px"
		onpointerenter={clearCloseTimer}
		onpointerleave={scheduleClose}
	>
		{text}
	</div>
{/if}

<style>
	.ui-tooltip {
		position: fixed;
		inset: auto;
		margin: 0;
		z-index: var(--z-toast);
		padding-block: var(--md-sys-space-1);
		padding-inline: var(--md-sys-space-2);
		border-radius: var(--md-sys-shape-corner-extra-small);
		border: 1px solid transparent;
		background: var(--md-sys-color-inverse-surface);
		color: var(--md-sys-color-inverse-on-surface);
		font-size: var(--text-xs);
		font-weight: 500;
		line-height: var(--leading-tight);
		white-space: nowrap;
		box-shadow: var(--md-sys-elevation-level2);
		pointer-events: auto;
	}

	.ui-tooltip.placement-right {
		transform: translateY(-50%);
	}

	.ui-tooltip.placement-top {
		transform: translate(-50%, -100%);
	}

	.ui-tooltip.placement-bottom {
		transform: translateX(-50%);
	}
</style>
