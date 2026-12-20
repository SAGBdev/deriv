<script lang="ts">
	export type IconName =
		| 'select'
		| 'write'
		| 'erase'
		| 'trash'
		| 'trash-2'
		| 'capture'
		| 'image-plus'
		| 'camera'
		| 'undo'
		| 'redo'
		| 'x-circle'
		| 'crosshair'
		| 'sliders'
		| 'sun'
		| 'moon'
		| 'sun-moon'
		| 'panel-left-open'
		| 'panel-left-close'
		| 'x'
		| 'grip-vertical'
		| 'refresh-cw'
		| 'check'
		| 'copy'
		| 'maximize-2'
		| 'minimize-2'
		| 'alert-circle'
		| 'sigma'
		| 'link-2'
		| 'unlink'
		| 'arrow-up'
		| 'arrow-down'
		| 'arrow-left'
		| 'arrow-right'
		| 'rotate-ccw'
		| 'crop'
		| 'message-square'
		| 'send'
		| 'download'
		| 'zoom-in'
		| 'zoom-out'
		| 'plus'
		| 'minus';

	interface Props {
		name: IconName;
		size?: number;
		class?: string;
	}

	let { name, size = 16, class: className = '' }: Props = $props();
</script>

<svg
	class={className}
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	{#if name === 'select'}
		<path d="M4 4l7.07 17 2.51-7.39L21 11.07z" />
	{:else if name === 'write'}
		<path
			d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
		/>
		<path d="m15 5 4 4" />
	{:else if name === 'erase'}
		<path
			d="M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21"
		/>
		<path d="m5.082 11.09 8.828 8.828" />
	{:else if name === 'trash'}
		<path d="M3 6h18" />
		<path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
		<path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
	{:else if name === 'trash-2'}
		<path d="M10 11v6" />
		<path d="M14 11v6" />
		<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
		<path d="M3 6h18" />
		<path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
	{:else if name === 'capture'}
		<path d="M3 7V5a2 2 0 0 1 2-2h2" />
		<path d="M17 3h2a2 2 0 0 1 2 2v2" />
		<path d="M21 17v2a2 2 0 0 1-2 2h-2" />
		<path d="M7 21H5a2 2 0 0 1-2-2v-2" />
	{:else if name === 'image-plus'}
		<path d="M16 5h6" />
		<path d="M19 2v6" />
		<path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" />
		<path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
		<circle cx="9" cy="9" r="2" />
	{:else if name === 'camera'}
		<path
			d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"
		/>
		<circle cx="12" cy="13" r="3" />
	{:else if name === 'undo'}
		<path d="M9 14 4 9l5-5" />
		<path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" />
	{:else if name === 'redo'}
		<path d="m15 14 5-5-5-5" />
		<path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
	{:else if name === 'x-circle'}
		<circle cx="12" cy="12" r="10" />
		<path d="m15 9-6 6" />
		<path d="m9 9 6 6" />
	{:else if name === 'crosshair'}
		<line x1="2" x2="5" y1="12" y2="12" />
		<line x1="19" x2="22" y1="12" y2="12" />
		<line x1="12" x2="12" y1="2" y2="5" />
		<line x1="12" x2="12" y1="19" y2="22" />
		<circle cx="12" cy="12" r="7" />
		<circle cx="12" cy="12" r="3" />
	{:else if name === 'sliders'}
		<path d="M21 4h-7" />
		<path d="M10 4H3" />
		<path d="M21 12h-9" />
		<path d="M8 12H3" />
		<path d="M21 20h-5" />
		<path d="M12 20H3" />
		<path d="M14 2v4" />
		<path d="M8 10v4" />
		<path d="M16 18v4" />
	{:else if name === 'sun'}
		<circle cx="12" cy="12" r="4" />
		<path d="M12 2v2" />
		<path d="M12 20v2" />
		<path d="m4.93 4.93 1.41 1.41" />
		<path d="m17.66 17.66 1.41 1.41" />
		<path d="M2 12h2" />
		<path d="M20 12h2" />
		<path d="m6.34 17.66-1.41 1.41" />
		<path d="m19.07 4.93-1.41 1.41" />
	{:else if name === 'moon'}
		<path
			d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
		/>
	{:else if name === 'sun-moon'}
		<path d="M12 2v2" />
		<path
			d="M14.837 16.385a6 6 0 1 1-7.223-7.222c.624-.147.97.66.715 1.248a4 4 0 0 0 5.26 5.259c.589-.255 1.396.09 1.248.715"
		/>
		<path d="M16 12a4 4 0 0 0-4-4" />
		<path d="m19 5-1.256 1.256" />
		<path d="M20 12h2" />
	{:else if name === 'panel-left-open'}
		<rect width="18" height="18" x="3" y="3" rx="2" />
		<path d="M9 3v18" />
		<path d="m14 9 3 3-3 3" />
	{:else if name === 'panel-left-close'}
		<rect width="18" height="18" x="3" y="3" rx="2" />
		<path d="M9 3v18" />
		<path d="m16 15-3-3 3-3" />
	{:else if name === 'x'}
		<path d="M18 6 6 18" />
		<path d="m6 6 12 12" />
	{:else if name === 'grip-vertical'}
		<circle cx="9" cy="6" r="1" />
		<circle cx="9" cy="12" r="1" />
		<circle cx="9" cy="18" r="1" />
		<circle cx="15" cy="6" r="1" />
		<circle cx="15" cy="12" r="1" />
		<circle cx="15" cy="18" r="1" />
	{:else if name === 'refresh-cw'}
		<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
		<path d="M21 3v5h-5" />
	{:else if name === 'check'}
		<path d="M20 6 9 17l-5-5" />
	{:else if name === 'copy'}
		<rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
		<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
	{:else if name === 'maximize-2'}
		<path d="M15 3h6v6" />
		<path d="M9 21H3v-6" />
		<path d="m21 3-7 7" />
		<path d="m3 21 7-7" />
	{:else if name === 'minimize-2'}
		<path d="M4 14h6v6" />
		<path d="M20 10h-6V4" />
		<path d="m14 10 7-7" />
		<path d="m3 21 7-7" />
	{:else if name === 'alert-circle'}
		<circle cx="12" cy="12" r="10" />
		<line x1="12" x2="12" y1="8" y2="12" />
		<line x1="12" x2="12.01" y1="16" y2="16" />
	{:else if name === 'sigma'}
		<path
			d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"
		/>
	{:else if name === 'link-2'}
		<path d="M9 17H7A5 5 0 0 1 7 7h2" />
		<path d="M15 7h2a5 5 0 1 1 0 10h-2" />
		<line x1="8" x2="16" y1="12" y2="12" />
	{:else if name === 'unlink'}
		<path
			d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"
		/>
		<path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71" />
		<line x1="8" x2="8" y1="2" y2="5" />
		<line x1="2" x2="5" y1="8" y2="8" />
		<line x1="16" x2="16" y1="19" y2="22" />
		<line x1="19" x2="22" y1="16" y2="16" />
	{:else if name === 'arrow-up'}
		<path d="m5 12 7-7 7 7" />
		<path d="M12 19V5" />
	{:else if name === 'arrow-down'}
		<path d="M12 5v14" />
		<path d="m19 12-7 7-7-7" />
	{:else if name === 'arrow-left'}
		<path d="m12 19-7-7 7-7" />
		<path d="M19 12H5" />
	{:else if name === 'arrow-right'}
		<path d="M5 12h14" />
		<path d="m12 5 7 7-7 7" />
	{:else if name === 'rotate-ccw'}
		<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
		<path d="M3 3v5h5" />
	{:else if name === 'crop'}
		<path d="M6 2v14a2 2 0 0 0 2 2h14" />
		<path d="M18 22V8a2 2 0 0 0-2-2H2" />
	{:else if name === 'message-square'}
		<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
	{:else if name === 'send'}
		<path
			d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"
		/>
		<path d="m21.854 2.147-10.94 10.939" />
	{:else if name === 'download'}
		<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
		<polyline points="7 10 12 15 17 10" />
		<line x1="12" x2="12" y1="15" y2="3" />
	{:else if name === 'zoom-in'}
		<circle cx="11" cy="11" r="8" />
		<line x1="21" x2="16.65" y1="21" y2="16.65" />
		<line x1="11" x2="11" y1="8" y2="14" />
		<line x1="8" x2="14" y1="11" y2="11" />
	{:else if name === 'zoom-out'}
		<circle cx="11" cy="11" r="8" />
		<line x1="21" x2="16.65" y1="21" y2="16.65" />
		<line x1="8" x2="14" y1="11" y2="11" />
	{:else if name === 'plus'}
		<path d="M5 12h14" />
		<path d="M12 5v14" />
	{:else if name === 'minus'}
		<path d="M5 12h14" />
	{/if}
</svg>

<style>
	svg {
		flex-shrink: 0;
	}
</style>
