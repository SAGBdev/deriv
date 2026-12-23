import { render } from 'vitest-browser-svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadKatex, renderKatexSync } from '#lib/workspace/popover-layout.ts';
import type { CaptureChain } from '#lib/workspace/graph.ts';
import type { CaptureGroup, ChainFormat } from '#lib/workspace/types.ts';
import ChainPopover from './ChainPopover.svelte';

vi.mock('#lib/workspace/popover-layout.ts', { spy: true });

function makeGroup(id: string, latex: string, comment = ''): CaptureGroup {
	return {
		id,
		rect: { x: 0, y: 0, width: 120, height: 60 },
		modelLabel: 'Mock',
		modelOverride: null,
		latex,
		comment,
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: false,
		zoomed: false,
		copied: false
	};
}

function makeChain(ids: string[] = ['g1', 'g2']): CaptureChain {
	return {
		id: ids[0] ?? 'g1',
		orderedIds: ids,
		links: ids.slice(0, -1).map((fromId, idx) => ({
			id: `l${idx + 1}`,
			fromId,
			toId: ids[idx + 1],
			label: ''
		})),
		nodeIndexById: new Map(ids.map((id, idx) => [id, idx + 1])),
		bounds: { x: 0, y: 0, width: 200, height: 120 },
		terminalId: ids[ids.length - 1] ?? 'g1'
	};
}

function makeProps(groups: CaptureGroup[], format: ChainFormat = 'aligned', chain = makeChain()) {
	return {
		chain,
		groups,
		camera: { x: 0, y: 0, zoom: 1 },
		stageWidth: 1000,
		stageHeight: 700,
		format,
		zoomed: false,
		docked: true,
		copied: false,
		onSetFormat: vi.fn(),
		onLatexChange: vi.fn(),
		onCommentChange: vi.fn(),
		onRerunCapture: vi.fn(),
		onUnlinkCapture: vi.fn(),
		onCopy: vi.fn(),
		onToggleZoom: vi.fn(),
		onClose: vi.fn()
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

	it('renders immediately on mount and debounces edits in aligned mode', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x^2 + 1');
		const g2 = makeGroup('g2', '2x = 4');
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(view.container.querySelector('.katex')).not.toBeNull();

		renderKatexSpy.mockClear();
		const g2Updated = makeGroup('g2', 'x = 2');
		await view.rerender({ ...props, groups: [g1, g2Updated] });

		// Debounced: should not re-render synchronously, and previous KaTeX stays visible
		expect(renderKatexSpy).not.toHaveBeenCalled();
		expect(view.container.querySelector('.katex')).not.toBeNull();
		expect(view.container.querySelector('.katex-fallback')).toBeNull();

		await vi.advanceTimersByTimeAsync(149);
		expect(renderKatexSpy).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('x &= 2'));
		expect(view.container.querySelector('.katex')).not.toBeNull();
	});

	it('coalesces rapid LaTeX and comment updates within 150 ms into a single render', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x^2 + 1', 'start');
		const g2 = makeGroup('g2', '2x = 4', 'step');
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		renderKatexSpy.mockClear();
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', '2x = 40', 'step')] });
		await vi.advanceTimersByTimeAsync(50);
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', '2x = 40', 'step 2')] });
		await vi.advanceTimersByTimeAsync(50);
		await view.rerender({ ...props, groups: [g1, makeGroup('g2', 'x = 20', 'divide by 2')] });

		expect(renderKatexSpy).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(150);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('x &= 20'));
		expect(renderKatexSpy).toHaveBeenCalledWith(expect.stringContaining('divide by 2'));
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

	it('renders immediately on format change, clears immediately when empty, and cancels stale timers on markdown switch', async () => {
		await loadKatex();
		vi.useFakeTimers();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x = 1');
		const g2 = makeGroup('g2', 'y = 2');
		const props = makeProps([g1, g2], 'aligned');

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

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
	});
});
