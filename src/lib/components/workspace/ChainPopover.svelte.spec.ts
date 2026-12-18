import { render } from 'vitest-browser-svelte';
import { describe, expect, it, vi } from 'vitest';
import { loadKatex, renderKatexSync } from '#lib/workspace/popover-layout.ts';
import type { CaptureChain } from '#lib/workspace/graph.ts';
import type { CaptureGroup } from '#lib/workspace/types.ts';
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

describe('ChainPopover KaTeX memoization', () => {
	it('does not re-render unchanged step LaTeX in markdown mode on unrelated updates', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();
		const g1 = makeGroup('g1', 'x^2 + 1', 'first');
		const g2 = makeGroup('g2', '2x = 4', 'second');
		const chain: CaptureChain = {
			id: 'g1',
			orderedIds: ['g1', 'g2'],
			links: [{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }],
			nodeIndexById: new Map([
				['g1', 1],
				['g2', 2]
			]),
			bounds: { x: 0, y: 0, width: 200, height: 120 },
			terminalId: 'g2'
		};

		const props = {
			chain,
			groups: [g1, g2],
			camera: { x: 0, y: 0, zoom: 1 },
			stageWidth: 1000,
			stageHeight: 700,
			format: 'markdown' as const,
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

	it('calls renderKatexSync once per LaTeX edit in aligned mode instead of twice', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const g1 = makeGroup('g1', 'x^2 + 1');
		const g2 = makeGroup('g2', '2x = 4');
		const chain: CaptureChain = {
			id: 'g1',
			orderedIds: ['g1', 'g2'],
			links: [{ id: 'l1', fromId: 'g1', toId: 'g2', label: '' }],
			nodeIndexById: new Map([
				['g1', 1],
				['g2', 2]
			]),
			bounds: { x: 0, y: 0, width: 200, height: 120 },
			terminalId: 'g2'
		};

		const props = {
			chain,
			groups: [g1, g2],
			camera: { x: 0, y: 0, zoom: 1 },
			stageWidth: 1000,
			stageHeight: 700,
			format: 'aligned' as const,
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

		const view = await render(ChainPopover, props);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);

		renderKatexSpy.mockClear();
		const g2Updated = makeGroup('g2', 'x = 2');
		await view.rerender({ ...props, groups: [g1, g2Updated] });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(view.container.querySelector('.katex')).not.toBeNull();
	});
});
