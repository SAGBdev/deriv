import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { loadKatex, renderKatexSync } from '#lib/latex/katex.ts';
import type { CaptureChain } from '#lib/workspace/graph.ts';
import { createTestCaptureGroup } from '#lib/workspace/test-helpers.ts';
import type { CaptureGroup, ChainFormat } from '#lib/workspace/types.ts';
import ChainPopover from './ChainPopover.svelte';

vi.mock('#lib/latex/katex.ts', { spy: true });

function makeGroup(id: string, latex: string, comment = ''): CaptureGroup {
	return createTestCaptureGroup(id, 0, 0, { width: 120, height: 60, latex, comment });
}

function makeChain(ids: string[] = ['g1', 'g2']): CaptureChain {
	const links: CaptureChain['links'] = [];
	for (let idx = 0; idx < ids.length - 1; idx++) {
		const fromId = ids[idx];
		const toId = ids[idx + 1];
		if (fromId && toId) {
			links.push({ id: `l${idx + 1}`, fromId, toId, label: '' });
		}
	}
	return {
		id: ids[0] ?? 'g1',
		orderedIds: ids,
		links,
		nodeIndexById: new Map(ids.map((id, idx) => [id, idx + 1])),
		bounds: { x: 0, y: 0, width: 200, height: 120 },
		terminalId: ids[ids.length - 1] ?? 'g1'
	};
}

function makeProps(groups: CaptureGroup[], format: ChainFormat = 'aligned', chain = makeChain()) {
	return {
		chain,
		groups,
		presentation: 'docked' as const,
		format,
		copied: false,
		actions: {
			onSetFormat: vi.fn(),
			onLatexChange: vi.fn(),
			onCommentChange: vi.fn(),
			onRerunCapture: vi.fn(),
			onUnlinkCapture: vi.fn(),
			onCopy: vi.fn(),
			onToggleZoom: vi.fn(),
			onClose: vi.fn()
		}
	};
}

afterEach(() => {
	vi.useRealTimers();
});

describe('ChainPopover KaTeX memoization', () => {
	it('does not re-render unchanged step LaTeX in markdown mode on unrelated updates', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();
		const g1 = makeGroup('g1', 'x^2 + 1', 'first');
		const g2 = makeGroup('g2', '2x = 4', 'second');
		const props = makeProps([g1, g2], 'markdown');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledWith('x^2 + 1');
		expect(renderKatexSpy).toHaveBeenCalledWith('2x = 4');

		// Unrelated prop update (copied toggles) should not re-run renderKatexSync
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, copied: true });
		expect(renderKatexSpy).not.toHaveBeenCalled();

		// Changing only g2's latex should re-render only g2 (1 call, not 2)
		const g2Updated = makeGroup('g2', 'x = 2', 'second');
		await view.rerender({ ...props, copied: true, groups: [g1, g2Updated] });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith('x = 2');
	});

	it('renders immediately on mount and coalesces rapid aligned-mode edits over 150 ms', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x^2 + 1', 'start');
		const g2 = makeGroup('g2', '2x = 4', 'step');
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(view.container.querySelector('.katex')).not.toBeNull();

		renderKatexSpy.mockClear();
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', '2x = 40', 'step')] });
		await vi.advanceTimersByTimeAsync(50);
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', '2x = 40', 'step 2')] });
		await vi.advanceTimersByTimeAsync(50);
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', 'x = 20', 'divide by 2')] });

		// Debounced: previous KaTeX stays visible with zero intermediate re-renders
		expect(renderKatexSpy).not.toHaveBeenCalled();
		expect(view.container.querySelector('.katex')).not.toBeNull();
		expect(view.container.querySelector('.katex-fallback')).toBeNull();

		await vi.advanceTimersByTimeAsync(149);
		expect(renderKatexSpy).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('x &= 20'));
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('divide by 2'));
		expect(view.container.querySelector('.katex')).not.toBeNull();
	});

	it('flushes a pending debounced render immediately on input blur without double rendering', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'a + b = c');
		const g2 = makeGroup('g2', 'a = c - b');
		const props = makeProps([g1, g2], 'gather');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		renderKatexSpy.mockClear();
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', 'b = c - a')] });
		expect(renderKatexSpy).not.toHaveBeenCalled();

		const latexInput = view.container.querySelectorAll<HTMLInputElement>('input.step-latex')[1];
		expect(latexInput).not.toBeUndefined();
		latexInput.dispatchEvent(new FocusEvent('blur'));

		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('b = c - a'));

		// Pending timer should have been cancelled so advancing time does not re-render
		await vi.advanceTimersByTimeAsync(200);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		// Comment input blur also flushes pending updates
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', 'b = c - a', 'rearranged')] });
		expect(renderKatexSpy).not.toHaveBeenCalled();

		const commentInput = view.container.querySelectorAll<HTMLInputElement>('input.step-comment')[1];
		expect(commentInput).not.toBeUndefined();
		commentInput.dispatchEvent(new FocusEvent('blur'));

		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('rearranged'));
		await vi.advanceTimersByTimeAsync(200);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
	});

	it('skips renderKatexSync when typing and deleting back to the same LaTeX', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x^2 + 1');
		const g2 = makeGroup('g2', '2x = 4');
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		renderKatexSpy.mockClear();
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', '2x = 45')] });
		await vi.advanceTimersByTimeAsync(60);
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', '2x = 4')] });

		await vi.advanceTimersByTimeAsync(200);
		expect(renderKatexSpy).not.toHaveBeenCalled();
	});

	it('renders immediately on chain.id or format change, clears when empty, and cancels stale timers on markdown switch and unmount', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x = 1');
		const g2 = makeGroup('g2', 'y = 2');
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		// Switching chain.id renders immediately
		renderKatexSpy.mockClear();
		const g3 = makeGroup('g3', 'z = 3');
		const g4 = makeGroup('g4', 'w = 4');
		await view.rerender({ ...props, chain: makeChain(['g3', 'g4']), groups: [g3, g4] });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('z &= 3'));

		// Switching aligned -> gather renders immediately
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, format: 'gather' });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('\\begin{gather}'));

		// Queue an edit, then switch to markdown: pending gather timer must be cancelled
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, format: 'gather', groups: [g1, makeGroup('g2', 'y = 3')] });
		expect(renderKatexSpy).not.toHaveBeenCalled();

		await view.rerender({ ...props, format: 'markdown', groups: [g1, makeGroup('g2', 'y = 3')] });
		const callsAfterMarkdownSwitch = renderKatexSpy.mock.calls.length;
		await vi.advanceTimersByTimeAsync(200);
		expect(renderKatexSpy).toHaveBeenCalledTimes(callsAfterMarkdownSwitch);

		// Clearing all output in aligned mode disables copy button and clears preview immediately
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, format: 'aligned', groups: [g1, g2] });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		renderKatexSpy.mockClear();
		await view.rerender({
			...props,
			format: 'aligned',
			groups: [makeGroup('g1', '   '), makeGroup('g2', '')]
		});
		expect(renderKatexSpy).not.toHaveBeenCalled();
		expect(view.container.querySelector('.empty-preview')).not.toBeNull();
		const copyBtn = view.container.querySelector<HTMLButtonElement>('button.copy-btn');
		expect(copyBtn?.disabled).toBe(true);

		// Transitioning back from empty to non-empty renders immediately
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, format: 'aligned', groups: [g1, g2] });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		// Queue an edit, then unmount: pending timer must be cancelled
		renderKatexSpy.mockClear();
		await view.rerender({ ...props, format: 'aligned', groups: [g1, makeGroup('g2', 'y = 9')] });
		expect(renderKatexSpy).not.toHaveBeenCalled();
		await view.unmount();
		await vi.advanceTimersByTimeAsync(200);
		expect(renderKatexSpy).not.toHaveBeenCalled();
	});

	it('renders persistent visible labels for step LaTeX and comment inputs and shows group index', async () => {
		const g1 = makeGroup('g1', 'x + 1 = 2', 'Start equation');
		const g2 = makeGroup('g2', 'x = 1', 'Subtract 1');
		const props = { ...makeProps([g1, g2], 'aligned'), groupIndex: 2 };

		const { container } = await render(ChainPopover, props);

		await expect.element(page.getByText('Group 2', { exact: true })).toBeVisible();
		await expect.element(page.getByText('2 linked', { exact: true })).toBeVisible();
		await expect.element(page.getByRole('group', { name: 'Group 2 actions' })).toBeVisible();

		for (const stepNum of [1, 2]) {
			const latexInput = page.getByRole('textbox', { name: `Step ${stepNum} LaTeX` });
			const commentInput = page.getByRole('textbox', { name: `Step ${stepNum} comment` });
			await expect.element(latexInput).toBeVisible();
			await expect.element(commentInput).toBeVisible();

			const latexLabel = container.querySelector<HTMLLabelElement>(
				`label[for="${CSS.escape(latexInput.element().id)}"]`
			);
			const commentLabel = container.querySelector<HTMLLabelElement>(
				`label[for="${CSS.escape(commentInput.element().id)}"]`
			);
			expect(latexLabel?.textContent?.trim()).toBe(`Step ${stepNum} LaTeX`);
			expect(commentLabel?.textContent?.trim()).toBe(`Step ${stepNum} comment`);
			await expect.element(page.getByText(`Step ${stepNum} LaTeX`, { exact: true })).toBeVisible();
			await expect
				.element(page.getByText(`Step ${stepNum} comment`, { exact: true }))
				.toBeVisible();
		}
	});
});

describe('ChainPopover OCR error rendering and announcements', () => {
	it('renders step.ocrError inline with role="alert" and announces failure assertively instead of success', async () => {
		resetAnnouncer();
		const g1 = createTestCaptureGroup('g1', 0, 0, { width: 120, height: 60, latex: 'x = 1' });
		const g2Running = createTestCaptureGroup('g2', 0, 80, {
			width: 120,
			height: 60,
			latex: '',
			isRecognizing: true
		});
		const props = makeProps([g1, g2Running], 'aligned');

		const view = await render(ChainPopover, props);
		await expect.poll(() => announcer.politeMessage).toBe('Updating linked captures…');

		const g2Failed = createTestCaptureGroup('g2', 0, 80, {
			width: 120,
			height: 60,
			latex: '',
			isRecognizing: false,
			ocrError: 'Provider request timed out'
		});
		await view.rerender({ ...props, groups: [g1, g2Failed] });

		await expect.element(page.getByRole('alert')).toHaveTextContent('Provider request timed out');
		await expect
			.poll(() => announcer.assertiveMessage)
			.toBe('Step 2 OCR error: Provider request timed out');
		expect(announcer.politeMessage).not.toBe('Linked captures updated.');
	});

	it('announces "Linked captures updated." politely when all steps finish without error', async () => {
		resetAnnouncer();
		const g1 = createTestCaptureGroup('g1', 0, 0, {
			width: 120,
			height: 60,
			latex: '',
			isRecognizing: true
		});
		const g2 = createTestCaptureGroup('g2', 0, 80, { width: 120, height: 60, latex: 'y = 2' });
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		await expect.poll(() => announcer.politeMessage).toBe('Updating linked captures…');

		const g1Done = createTestCaptureGroup('g1', 0, 0, {
			width: 120,
			height: 60,
			latex: 'x = 1',
			isRecognizing: false,
			ocrError: null
		});
		await view.rerender({ ...props, groups: [g1Done, g2] });

		await expect.poll(() => announcer.politeMessage).toBe('Linked captures updated.');
		expect(announcer.assertiveMessage).toBe('');
		expect(view.container.querySelector('[role="alert"]')).toBeNull();
	});
});
