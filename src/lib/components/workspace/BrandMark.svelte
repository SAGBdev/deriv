<script lang="ts">
	interface Props {
		thin?: boolean;
	}

	let { thin = false }: Props = $props();
</script>

<div class={['brand-mark', { thin }]} role="img" aria-label="Deriv logo" title="Deriv">
	<svg class="brand-mark-svg" viewBox="0 0 170 64" fill="none" aria-hidden="true">
		<path
			d="M10.9 16.42C17.95 5.07 35.1 5.32 36.52 19.27C38.33 37.09 27.2 56.28 14.7 55.67C7.08 55.3 4.94 48.56 5.39 42.93C6.07 34.64 13.65 26.93 22.98 27.91C33.43 29.01 40.75 38.19 43.97 46.72"
			stroke="currentColor"
			stroke-width="6.6"
			stroke-linecap="butt"
		/>
		<path
			fill-rule="evenodd"
			d="M87.23 42.19H59.04C59.47 47.6 62.43 52.11 67.82 52.11C72.67 52.11 76.8 50.93 77.88 47.03H85.7C83.75 56.4 77.74 58.78 67.82 58.78C57.9 58.78 50.58 50.27 50.58 39.64C50.58 29.02 57.68 20.18 68.42 20.18C79.15 20.18 87.23 26.06 87.23 39.43V42.19ZM59.04 36.01H79.1C78.66 29.45 72.86 26.85 68.42 26.85C63.97 26.85 59.47 29.45 59.04 36.01Z"
			fill="currentColor"
		/>
		<path
			d="M93.11 20.87H100.78V26.9C102.3 22.89 106.89 20.18 111.44 20.18H113.23V28.46H109.13C104.69 28.46 100.78 32.69 100.78 39.03V58.33H93.11Z"
			fill="currentColor"
		/>
		<circle cx="122.52" cy="10.85" r="5.04" fill="currentColor" />
		<rect x="118.73" y="20.83" width="7.81" height="37.57" fill="currentColor" />
		<path
			d="M131.14 20.89H139.45L149.64 50.54L159.6 20.89H167.89L153.92 58.24H145.13Z"
			fill="currentColor"
		/>
	</svg>
</div>

<style>
	/* Bottom brand mark living in the shell gutter */
	.brand-mark {
		display: flex;
		align-items: center;
		flex-shrink: 0;
		inline-size: 1.375rem;
		block-size: 1.875rem;
		overflow: hidden;
		color: var(--md-sys-color-on-surface);
		transition: inline-size var(--motion) ease;
	}

	.brand-mark-svg {
		display: block;
		flex-shrink: 0;
		inline-size: auto;
		block-size: 1.625rem;
	}

	@media (min-width: 48rem) {
		.brand-mark {
			--brand-inset: calc(var(--sidebar-icon-inset) - var(--md-sys-space-0-5));
			inline-size: 5.625rem;
			block-size: 2rem;
			padding-inline-start: var(--brand-inset);
			box-sizing: border-box;
		}

		.brand-mark-svg {
			block-size: 1.75rem;
		}

		/* Clips right in the gap between 'd' and 'e' without shifting 'd' */
		.brand-mark.thin {
			inline-size: calc(var(--brand-inset) + 1.34375rem);
		}
	}
</style>
