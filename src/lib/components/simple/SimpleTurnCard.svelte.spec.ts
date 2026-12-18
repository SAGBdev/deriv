import { render } from 'vitest-browser-svelte';
import { describe, expect, it, vi } from 'vitest';
import { loadKatex, renderKatexSync } from '#lib/ocr/katex.ts';
import type { OcrModelOption } from '#lib/ocr/types.ts';
import type { SimpleTurn } from '#lib/simple/types.ts';
import SimpleTurnCard from './SimpleTurnCard.svelte';

vi.mock('#lib/ocr/katex.ts', { spy: true });

const SAMPLE_OPTIONS: OcrModelOption[] = [
	{
		value: 'mock',
		label: 'Mock OCR',
		group: 'providers',
		selection: { providerId: 'mock' }
	}
];

function makeTurn(latex: string): SimpleTurn {
	return {
		id: 'turn-1',
		createdAt: 1,
		imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
		input: { blob: new Blob(), width: 100, height: 40 },
		wasCropped: false,
		modelOverride: null,
		modelLabel: 'Mock OCR',
		status: 'done',
		progress: null,
		latex,
		durationMs: 42,
		note: null,
		error: null,
		copiedMode: null
	};
}

describe('SimpleTurnCard KaTeX rendering', () => {
	it('calls renderKatexSync once per LaTeX edit instead of twice', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const baseProps = {
			turn: makeTurn('x^2 + 1'),
			index: 1,
			activeModelValue: 'mock',
			modelOptions: SAMPLE_OPTIONS,
			onInspectImage: vi.fn(),
			onCancel: vi.fn(),
			onUpdateLatex: vi.fn(),
			onCopy: vi.fn(),
			onRerun: vi.fn(),
			onDelete: vi.fn(),
			onOpenSettings: vi.fn()
		};

		const view = await render(SimpleTurnCard, baseProps);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith('x^2 + 1');
		expect(view.container.querySelector('.katex')).not.toBeNull();

		renderKatexSpy.mockClear();
		await view.rerender({ ...baseProps, turn: makeTurn('\\int_0^1 x\\,dx') });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith('\\int_0^1 x\\,dx');
		expect(view.container.querySelector('.katex')).not.toBeNull();
	});
});
