import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { createRawSnippet } from 'svelte';
import Tooltip from './Tooltip.svelte';

interface TooltipTriggerProps {
	'aria-describedby': string | undefined;
	onpointerenter: (e: PointerEvent) => void;
	onpointerleave: () => void;
	onfocus: (e: FocusEvent) => void;
	onblur: () => void;
}

function makeTriggerSnippet(label: string) {
	return createRawSnippet<[TooltipTriggerProps]>((getProps) => ({
		render: () => `<button type="button">${label}</button>`,
		setup: (node: Element) => {
			$effect(() => {
				const props = getProps();
				if (props['aria-describedby']) {
					node.setAttribute('aria-describedby', props['aria-describedby']);
				} else {
					node.removeAttribute('aria-describedby');
				}
			});
			const onPointerEnter = (e: Event) => getProps().onpointerenter(e as PointerEvent);
			const onPointerLeave = () => getProps().onpointerleave();
			const onFocus = (e: Event) => getProps().onfocus(e as FocusEvent);
			const onBlur = () => getProps().onblur();
			node.addEventListener('pointerenter', onPointerEnter);
			node.addEventListener('pointerleave', onPointerLeave);
			node.addEventListener('focus', onFocus);
			node.addEventListener('blur', onBlur);
			return () => {
				node.removeEventListener('pointerenter', onPointerEnter);
				node.removeEventListener('pointerleave', onPointerLeave);
				node.removeEventListener('focus', onFocus);
				node.removeEventListener('blur', onBlur);
			};
		}
	}));
}

describe('Tooltip.svelte', () => {
	it('links aria-describedby on focus, stays visible when hovered, and dismisses on Escape without moving focus', async () => {
		await render(Tooltip, {
			text: 'Write (W)',
			enabled: true,
			closeDelayMs: 120,
			tooltipClass: 'rail-tooltip',
			trigger: makeTriggerSnippet('Write')
		});

		const btn = page.getByRole('button', { name: 'Write' });
		const btnEl = btn.element() as HTMLButtonElement;
		btnEl.focus();

		const tooltip = page.getByRole('tooltip');
		await expect.element(tooltip).toBeVisible();
		await expect.element(tooltip).toHaveTextContent('Write (W)');
		expect(btnEl.getAttribute('aria-describedby')).toBe(tooltip.element().id);
		expect(getComputedStyle(tooltip.element()).pointerEvents).toBe('auto');

		// Moving pointer from trigger to tooltip keeps it visible past closeDelayMs
		btnEl.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
		tooltip.element().dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
		await new Promise((resolve) => setTimeout(resolve, 180));
		await expect.element(tooltip).toBeVisible();

		// Pressing Escape dismisses tooltip without shifting focus away from button
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
		expect(document.activeElement).toBe(btnEl);
		expect(btnEl.hasAttribute('aria-describedby')).toBe(false);
	});
});
