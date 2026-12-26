import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { createFocusRegistry, FOCUS_REGISTRY_CONTEXT_KEY } from '#lib/a11y/focus-registry.ts';
import { loadKatex, renderKatexResultSync } from '#lib/latex/katex.ts';
import type { OcrModelOption } from '#lib/ocr/types.ts';
import type { SimpleTurn } from '#lib/simple/types.ts';
import SimpleTurnCard from './SimpleTurnCard.svelte';

vi.mock('#lib/latex/katex.ts', { spy: true });

const SAMPLE_OPTIONS: OcrModelOption[] = [
	{
		value: 'onnx-worker:pix2text-mfr-1.5',
		label: 'Pix2Text MFR 1.5',
		group: 'onnx'
	},
	{
		value: 'ollama',
		label: 'Ollama',
		group: 'providers'
	},
	{
		value: 'byok',
		label: 'API Key',
		group: 'providers'
	}
];

function makeTurn(latex: string, overrides: Partial<SimpleTurn> = {}): SimpleTurn {
	return {
		id: 'turn-1',
		imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
		input: { blob: new Blob(), width: 100, height: 40 },
		wasCropped: false,
		modelOverride: null,
		modelLabel: 'Pix2Text MFR 1.5',
		status: 'done',
		progress: null,
		latex,
		durationMs: 42,
		error: null,
		copiedMode: null,
		...overrides
	};
}

function makeProps(overrides: Partial<Parameters<typeof render<typeof SimpleTurnCard>>[1]> = {}) {
	return {
		turn: makeTurn('x^2 + 1'),
		index: 1,
		activeModelValue: 'onnx-worker:pix2text-mfr-1.5',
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
	it('calls renderKatexResultSync once per LaTeX edit instead of twice', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexResultSync);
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

	it('renders an accessible parse error state and wires aria-invalid and aria-describedby in edit mode', async () => {
		await loadKatex();
		const baseProps = makeProps({ turn: makeTurn('\\sqrt{x') });
		const view = await render(SimpleTurnCard, baseProps);

		await page.getByRole('button', { name: 'Edit' }).click();
		const errorBlock = view.container.querySelector<HTMLElement>('.math-error');
		expect(errorBlock).not.toBeNull();
		expect(errorBlock?.getAttribute('role')).toBeNull();
		expect(errorBlock?.querySelector('svg')).not.toBeNull();
		await expect.element(page.getByText('LaTeX parse error')).toBeVisible();

		const textarea = page.getByRole('textbox', { name: 'LaTeX source for recognition 1' });
		await expect.element(textarea).toHaveAttribute('aria-invalid', 'true');
		await expect.element(textarea).toHaveAttribute('aria-describedby', errorBlock!.id);

		await view.rerender({ ...baseProps, turn: makeTurn('') });
		await expect.poll(() => view.container.querySelector('.math-error')).toBeNull();
		expect(textarea.element().hasAttribute('aria-invalid')).toBe(false);
		expect(textarea.element().hasAttribute('aria-describedby')).toBe(false);
	});
});

describe('SimpleTurnCard model selection and rerun', () => {
	it('passes the parsed pending model selection when clicking Rerun and clears pending state', async () => {
		const onRerun = vi.fn();
		const props = makeProps({ onRerun });
		await render(SimpleTurnCard, props);

		await page.getByLabelText('Model for recognition 1').selectOptions('ollama');
		expect(onRerun).not.toHaveBeenCalled();

		const rerunBtn = page.getByRole('button', { name: 'Rerun recognition 1' });
		await expect.element(rerunBtn).toHaveClass('pending');
		await rerunBtn.click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1', { providerId: 'ollama' });
		await expect.element(rerunBtn).not.toHaveClass('pending');

		// Clicking Rerun again with no new pending selection calls onRerun(turn.id) only
		onRerun.mockClear();
		await rerunBtn.click();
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
			activeModelValue: 'onnx-worker:pix2text-mfr-1.5',
			onRerun
		});
		await render(SimpleTurnCard, props);

		await page
			.getByLabelText('Model for recognition 1')
			.selectOptions('onnx-worker:pix2text-mfr-1.5');
		expect(onRerun).not.toHaveBeenCalled();

		await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
		expect(onRerun).toHaveBeenCalledTimes(1);
		expect(onRerun).toHaveBeenCalledWith('turn-1', {
			providerId: 'onnx-worker',
			onnxPresetId: 'pix2text-mfr-1.5'
		});
	});

	it('falls back to onRerun(turn.id) if parseModelSelection returns null', async () => {
		const onRerun = vi.fn();
		const optionsWithInvalid: OcrModelOption[] = [
			...SAMPLE_OPTIONS,
			{
				value: 'unknown-provider',
				label: 'Unknown',
				group: 'providers'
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

	it('transfers focus to surviving card controls or #simple-main on Cancel, Retry, Rerun, and Delete', async () => {
		const simpleMain = document.createElement('main');
		simpleMain.id = 'simple-main';
		simpleMain.tabIndex = -1;
		simpleMain.style.width = '400px';
		simpleMain.style.height = '200px';
		document.body.appendChild(simpleMain);

		try {
			const focusRegistry = createFocusRegistry();
			focusRegistry.register('simple-main', simpleMain);
			const turn = $state(makeTurn('', { status: 'running' }));
			let unmountView: (() => Promise<void>) | null = null;
			const view = await render(SimpleTurnCard, {
				props: makeProps({
					turn,
					onCancel: () => {
						turn.status = 'cancelled';
					},
					onRerun: () => {
						turn.status = 'running';
						turn.error = null;
					},
					onDelete: () => {
						void unmountView?.();
					}
				}),
				context: new Map([[FOCUS_REGISTRY_CONTEXT_KEY, focusRegistry]])
			});
			unmountView = view.unmount;

			// Cancel (running -> cancelled) focuses Retry
			await page.getByRole('button', { name: 'Cancel' }).click();
			await expect
				.poll(() => document.activeElement)
				.toBe(page.getByRole('button', { name: 'Retry' }).element());

			// Retry (cancelled -> running) focuses Cancel
			await page.getByRole('button', { name: 'Retry' }).click();
			await expect
				.poll(() => document.activeElement)
				.toBe(page.getByRole('button', { name: 'Cancel' }).element());

			// Error Retry (error -> running) focuses Cancel
			turn.status = 'error';
			turn.error = 'Boom';
			await expect.element(page.getByRole('button', { name: 'Retry' })).toBeVisible();
			await page.getByRole('button', { name: 'Retry' }).click();
			await expect
				.poll(() => document.activeElement)
				.toBe(page.getByRole('button', { name: 'Cancel' }).element());

			// Rerun (done -> running) focuses Cancel
			turn.status = 'done';
			turn.latex = 'x^2 + 1';
			await expect.element(page.getByRole('button', { name: 'Rerun recognition 1' })).toBeVisible();
			await page.getByRole('button', { name: 'Rerun recognition 1' }).click();
			await expect
				.poll(() => document.activeElement)
				.toBe(page.getByRole('button', { name: 'Cancel' }).element());

			// Delete falls back to #simple-main when card unmounts
			turn.status = 'done';
			turn.latex = 'x^2 + 1';
			await expect
				.element(page.getByRole('button', { name: 'Delete recognition 1' }))
				.toBeVisible();
			await page.getByRole('button', { name: 'Delete recognition 1' }).click();
			await expect.poll(() => document.activeElement).toBe(simpleMain);
		} finally {
			simpleMain.remove();
		}
	});
	it('announces "Recognition cancelled." politely when a running turn is cancelled', async () => {
		resetAnnouncer();
		const turn = $state(
			makeTurn('', {
				status: 'running',
				progress: { status: 'recognizing', message: 'Running OCR…' }
			})
		);
		await render(
			SimpleTurnCard,
			makeProps({
				turn,
				onCancel: () => {
					turn.status = 'cancelled';
				}
			})
		);

		await expect.poll(() => announcer.politeMessage).toBe('Running OCR…');

		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect.poll(() => announcer.politeMessage).toBe('Recognition cancelled.');
	});

	it('exposes the indexed LaTeX label as both a visible label and textarea accessible name', async () => {
		const { container } = await render(SimpleTurnCard, makeProps({ index: 2 }));

		await page.getByRole('button', { name: 'Edit' }).click();

		const textarea = page.getByRole('textbox', { name: 'LaTeX source for recognition 2' });
		await expect.element(textarea).toBeVisible();
		expect(textarea.element().getAttribute('aria-label')).toBeNull();

		const label = container.querySelector<HTMLLabelElement>(
			`label[for="${CSS.escape(textarea.element().id)}"]`
		);
		expect(label).not.toBeNull();
		expect(label?.classList.contains('sr-only')).toBe(false);
		await expect
			.element(page.getByText('LaTeX source for recognition 2', { exact: true }))
			.toBeVisible();
	});

	it('treats download progress values as 0..100 without multiplying 1% into 100%', async () => {
		const turn = $state(
			makeTurn('', {
				status: 'running',
				progress: { status: 'downloading', progress: 1, message: 'Loading model (1%)…' }
			})
		);
		await render(SimpleTurnCard, makeProps({ turn }));

		const bar = page.getByRole('progressbar', { name: 'OCR progress' });
		await expect.element(bar).toHaveAttribute('aria-valuenow', '1');

		turn.progress = { status: 'downloading', progress: 0, message: 'Loading model (0%)…' };
		await expect.element(bar).toHaveAttribute('aria-valuenow', '0');

		turn.progress = { status: 'downloading', progress: 50, message: 'Loading model (50%)…' };
		await expect.element(bar).toHaveAttribute('aria-valuenow', '50');
	});
});
