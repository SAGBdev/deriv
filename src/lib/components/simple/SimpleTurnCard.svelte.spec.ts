import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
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
	},
	{
		value: 'ollama',
		label: 'Ollama',
		group: 'providers',
		selection: { providerId: 'ollama' }
	},
	{
		value: 'byok',
		label: 'API Key',
		group: 'providers',
		selection: { providerId: 'byok' }
	}
];

function makeTurn(latex: string, overrides: Partial<SimpleTurn> = {}): SimpleTurn {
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
		copiedMode: null,
		...overrides
	};
}

function makeProps(overrides: Partial<Parameters<typeof render<typeof SimpleTurnCard>>[1]> = {}) {
	return {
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
		onOpenSettings: vi.fn(),
		...overrides
	};
}

describe('SimpleTurnCard KaTeX rendering', () => {
	it('calls renderKatexSync once per LaTeX edit instead of twice', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexSync);
		renderKatexSpy.mockClear();

		const baseProps = makeProps();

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

describe('SimpleTurnCard model selection and rerun', () => {
	it('updates select value without calling onRerun and keeps select mounted', async () => {
		const onRerun = vi.fn();
		const props = makeProps({ onRerun });
		const view = await render(SimpleTurnCard, props);

		const selectLocator = page.getByLabelText('Model for recognition 1');
		await selectLocator.selectOptions('ollama');

		const selectEl = view.container.querySelector<HTMLSelectElement>('select.turn-model-select');
		expect(selectEl).not.toBeNull();
		expect(selectEl?.value).toBe('ollama');
		expect(onRerun).not.toHaveBeenCalled();
	});

	it('passes the parsed pending model selection when clicking Rerun and clears pending state', async () => {
		const onRerun = vi.fn();
		const props = makeProps({ onRerun });
		await render(SimpleTurnCard, props);

		await page.getByLabelText('Model for recognition 1').selectOptions('ollama');
		expect(onRerun).not.toHaveBeenCalled();

		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1', { providerId: 'ollama' });

		// Clicking Rerun again with no new pending selection calls onRerun(turn.id) only
		onRerun.mockClear();
		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1');
	});

	it('passes parsed selection when changing an overridden turn back to activeModelValue', async () => {
		const onRerun = vi.fn();
		const props = makeProps({
			turn: makeTurn('x^2 + 1', {
				modelOverride: { providerId: 'ollama' },
				modelLabel: 'Ollama'
			}),
			activeModelValue: 'mock',
			onRerun
		});
		await render(SimpleTurnCard, props);

		await page.getByLabelText('Model for recognition 1').selectOptions('mock');
		expect(onRerun).not.toHaveBeenCalled();

		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1', { providerId: 'mock' });
	});

	it('calls onRerun with only turn.id when no model change is pending', async () => {
		const onRerun = vi.fn();
		const props = makeProps({ onRerun });
		await render(SimpleTurnCard, props);

		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1');
	});

	it('falls back to onRerun(turn.id) if parseModelSelection returns null', async () => {
		const onRerun = vi.fn();
		const optionsWithInvalid: OcrModelOption[] = [
			...SAMPLE_OPTIONS,
			{
				value: 'unknown-provider',
				label: 'Unknown',
				group: 'providers',
				selection: { providerId: 'mock' }
			}
		];
		const props = makeProps({ modelOptions: optionsWithInvalid, onRerun });
		await render(SimpleTurnCard, props);

		await page.getByLabelText('Model for recognition 1').selectOptions('unknown-provider');
		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();

		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1');
	});

	it('resets pending model selection when activeModelValue or turn.id changes externally', async () => {
		const onRerun = vi.fn();
		const props = makeProps({ onRerun });
		const view = await render(SimpleTurnCard, props);

		await page.getByLabelText('Model for recognition 1').selectOptions('ollama');
		const selectEl = view.container.querySelector<HTMLSelectElement>('select.turn-model-select');
		expect(selectEl?.value).toBe('ollama');

		// External activeModelValue change resets pending selection
		await view.rerender({ ...props, activeModelValue: 'byok' });
		expect(selectEl?.value).toBe('byok');

		// Pending selection again, then external turn.id change resets it
		await page.getByLabelText('Model for recognition 1').selectOptions('ollama');
		expect(selectEl?.value).toBe('ollama');

		await view.rerender({
			...props,
			activeModelValue: 'byok',
			turn: makeTurn('y = mx + b', { id: 'turn-2' })
		});
		expect(selectEl?.value).toBe('byok');

		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-2');
	});
});
