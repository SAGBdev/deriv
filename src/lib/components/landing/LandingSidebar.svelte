<script lang="ts">
	import { resolve } from '$app/paths';
	import Icon from '#lib/components/ui/Icon.svelte';
	import BrandMark from '#lib/components/workspace/BrandMark.svelte';
	import type { ThemePreference } from '#lib/theme.ts';

	interface OutlineItem {
		id: string;
		label: string;
		icon: 'crosshair' | 'capture' | 'sigma' | 'link-2' | 'sliders';
	}

	interface Props {
		items: readonly OutlineItem[];
		activeId: string;
		collapsed: boolean;
		themePreference: ThemePreference;
		onToggleCollapse: () => void;
		onCycleTheme: () => void;
	}

	let { items, activeId, collapsed, themePreference, onToggleCollapse, onCycleTheme }: Props =
		$props();

	const themeIcon = $derived<'moon' | 'sun' | 'sun-moon'>(
		themePreference === 'dark' ? 'moon' : themePreference === 'light' ? 'sun' : 'sun-moon'
	);

	const themeLabel = $derived(
		themePreference === 'dark'
			? 'Theme: Dark'
			: themePreference === 'light'
				? 'Theme: Light'
				: 'Theme: System'
	);
</script>

<aside class={['landing-sidebar', { collapsed }]} aria-label="Deriv site navigation">
	<div class="sidebar-top">
		<a class="brand-link" href="#overview" aria-label="Deriv home">
			<BrandMark thin={collapsed} />
		</a>
		<div class="mobile-actions">
			<button
				type="button"
				class="icon-btn mobile-theme-btn"
				onclick={onCycleTheme}
				aria-label={`${themeLabel}. Click to switch theme.`}
				title={themeLabel}
			>
				<Icon name={themeIcon} size={16} />
			</button>
			<a class="mobile-cta" href={resolve('/app')}>
				<Icon name="write" size={14} />
				<span>Open canvas</span>
			</a>
		</div>
		<button
			type="button"
			class="icon-btn collapse-btn"
			onclick={onToggleCollapse}
			aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
			aria-expanded={!collapsed}
			title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
		>
			<Icon name={collapsed ? 'panel-left-open' : 'panel-left-close'} size={16} />
		</button>
	</div>

	<nav class="outline-nav" aria-label="Page outline">
		{#if !collapsed}
			<span class="nav-heading">Outline</span>
		{/if}
		<ul class="outline-list">
			{#each items as item (item.id)}
				<li>
					<a
						class={['outline-link', { active: activeId === item.id }]}
						href={`#${item.id}`}
						aria-current={activeId === item.id ? 'location' : undefined}
						aria-label={collapsed ? item.label : undefined}
						title={collapsed ? item.label : undefined}
					>
						<span class="outline-icon"><Icon name={item.icon} size={16} /></span>
						{#if !collapsed}
							<span class="outline-label">{item.label}</span>
						{/if}
					</a>
				</li>
			{/each}
		</ul>
	</nav>

	<div class="sidebar-footer">
		<button
			type="button"
			class="footer-btn"
			onclick={onCycleTheme}
			aria-label={`${themeLabel}. Click to switch theme.`}
			title={themeLabel}
		>
			<span class="outline-icon"><Icon name={themeIcon} size={16} /></span>
			{#if !collapsed}
				<span class="outline-label">{themeLabel}</span>
			{/if}
		</button>

		<a
			class="sidebar-cta"
			href={resolve('/app')}
			aria-label={collapsed ? 'Open canvas' : undefined}
			title={collapsed ? 'Open canvas' : undefined}
		>
			<span class="outline-icon"><Icon name="write" size={16} /></span>
			{#if !collapsed}
				<span class="outline-label">Open canvas</span>
			{/if}
		</a>
	</div>
</aside>

<style>
	.landing-sidebar {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding-inline: var(--space-3);
		padding-block: var(--space-2-5);
		background: var(--color-shell);
		z-index: 10;
	}

	.sidebar-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
		min-block-size: 2.25rem;
	}

	.brand-link {
		display: inline-flex;
		align-items: center;
		text-decoration: none;
		color: var(--color-fg);
		border-radius: var(--radius-sm);
		padding: var(--space-0-5);
	}

	/* Show full Deriv wordmark in mobile top bar instead of clipped 22px rail mark */
	.brand-link :global(.brand-mark) {
		inline-size: auto;
		padding-inline-start: 0;
	}

	.mobile-actions {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}

	.mobile-cta {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1-5);
		min-block-size: 2.25rem;
		padding-inline: var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition: opacity var(--motion) ease;
	}

	.mobile-cta:hover {
		opacity: 0.9;
	}

	.icon-btn {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		inline-size: 2.25rem;
		block-size: 2.25rem;
		padding: 0;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		cursor: pointer;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.icon-btn:hover {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.collapse-btn {
		display: none;
	}

	.outline-nav {
		display: flex;
		flex-direction: column;
		gap: var(--space-1-5);
		overflow-x: auto;
		scrollbar-width: none;
	}

	.outline-nav::-webkit-scrollbar {
		display: none;
	}

	.nav-heading {
		display: none;
		padding-inline: var(--space-2-5);
		font-size: var(--text-xs);
		font-weight: 500;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-fg-subtle);
	}

	.outline-list {
		margin: 0;
		padding: var(--space-0-5);
		list-style: none;
		display: flex;
		flex-direction: row;
		gap: var(--space-1);
	}

	.outline-link {
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: var(--space-2-5);
		min-block-size: 2.25rem;
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1-5);
		border-radius: var(--radius-sm);
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		text-decoration: none;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.outline-link:hover {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.outline-link.active {
		background: var(--color-bg-subtle);
		color: var(--color-fg);
		font-weight: 500;
		box-shadow: 0 0 0 1px var(--color-border-subtle);
	}

	.outline-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.sidebar-footer {
		display: none;
	}

	.footer-btn {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		gap: var(--space-2-5);
		min-block-size: 2.25rem;
		padding-inline: var(--space-2-5);
		padding-block: var(--space-1-5);
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-fg-muted);
		font-size: var(--text-sm);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color var(--motion) ease,
			color var(--motion) ease;
	}

	.footer-btn:hover {
		background: var(--color-bg-muted);
		color: var(--color-fg);
	}

	.sidebar-cta {
		box-sizing: border-box;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-block-size: 2.25rem;
		padding-inline: var(--space-3);
		padding-block: var(--space-1-5);
		border-radius: var(--radius-sm);
		background: var(--color-accent);
		color: var(--color-accent-fg);
		font-size: var(--text-sm);
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition: opacity var(--motion) ease;
	}

	.sidebar-cta:hover {
		opacity: 0.9;
	}

	@media (min-width: 48rem) {
		.landing-sidebar {
			position: sticky;
			inset-block-start: 0;
			block-size: 100dvh;
			inline-size: var(--sidebar-width-wide);
			flex-shrink: 0;
			gap: var(--space-3);
			padding-inline: var(--sidebar-pad-inline);
			padding-block: var(--sidebar-pad-block);
			transition: inline-size var(--motion) ease;
		}

		.landing-sidebar.collapsed {
			inline-size: var(--sidebar-width-thin);
			align-items: center;
		}

		.mobile-actions {
			display: none;
		}

		.collapse-btn {
			display: inline-flex;
		}

		.brand-link :global(.brand-mark) {
			inline-size: 5rem;
			padding-inline-start: var(--space-1-5);
		}

		.landing-sidebar.collapsed .brand-link :global(.brand-mark) {
			inline-size: 1.34375rem;
			padding-inline-start: 0;
		}

		.landing-sidebar.collapsed .sidebar-top {
			flex-direction: column;
			gap: var(--space-2);
		}

		.outline-nav {
			flex: 1 1 auto;
			overflow-x: visible;
			overflow-y: auto;
			inline-size: 100%;
		}

		.nav-heading {
			display: block;
		}

		.outline-list {
			flex-direction: column;
			padding: var(--space-0-5) 0;
			inline-size: 100%;
		}

		.landing-sidebar.collapsed .outline-link,
		.landing-sidebar.collapsed .footer-btn,
		.landing-sidebar.collapsed .sidebar-cta {
			justify-content: center;
			padding-inline: 0;
			inline-size: 2.5rem;
			margin-inline: auto;
		}

		.sidebar-footer {
			display: flex;
			flex-direction: column;
			align-items: stretch;
			gap: var(--space-2);
			padding-block-start: var(--space-2-5);
			border-block-start: 1px solid var(--color-border-subtle);
			inline-size: 100%;
		}

		.footer-btn,
		.sidebar-cta {
			inline-size: 100%;
		}
	}
</style>
