import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { loadKatex, renderKatexResultSync } from '#lib/latex/katex.ts';
import type { OcrModelOption } from '#lib/ocr/types.ts';
import { createTestCaptureGroup } from '#lib/workspace/test-helpers.ts';
import type { CaptureGroup } from '#lib/workspace/types.ts';
import CapturePopover from './CapturePopover.svelte';
import type { CapturePopoverActions, CapturePopoverOcrContext } from './contracts.ts';

vi.mock('#lib/latex/katex.ts', { spy: true });

const SAMPLE_OPTIONS: OcrModelOption[] = [
	{
		value: 'onnx-worker:pix2text-mfr-1.5',
		label: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
		group: 'onnx'
	},
	{
		value: 'onnx-worker:texify',
		label: 'Texify q8 (~240 MB · Multi-line)',
		group: 'onnx'
	},
	{
		value: 'byok',
		label: 'Gemini · gemini-2.5-flash (no key)',
		group: 'providers'
	},
	{
		value: 'ollama',
		label: 'Ollama',
		group: 'providers'
	}
];

function makeOcr(summary = 'Pix2Text MFR 1.5 (~73 MB · Handwritten)'): CapturePopoverOcrContext {
	return {
		activeProviderLabel: 'In-Browser ONNX',
		globalModelSummary: summary,
		modelOptions: SAMPLE_OPTIONS
	};
}

function makeActions(overrides: Partial<CapturePopoverActions> = {}): CapturePopoverActions {
	return {
		onLatexChange: vi.fn(),
		onChangeModel: vi.fn(),
		onDblClick: vi.fn(),
		onRerun: vi.fn(),
		onCopy: vi.fn(),
		onDelete: vi.fn(),
		onClose: vi.fn(),
		...overrides
	};
}

function makeGroup(overrides: Partial<CaptureGroup> = {}): CaptureGroup {
	return createTestCaptureGroup('cap-1', 40, 40, {
		width: 200,
		height: 120,
		modelLabel: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
		latex: 'x^2 + 1',
		...overrides
	});
}

describe('CapturePopover model selector', () => {
	beforeEach(() => {
		resetAnnouncer();
	});

	it('stages model selection locally without rerunning until Re-run OCR is clicked', async () => {
		const onChangeModel = vi.fn();
		const onRerun = vi.fn();

		const { container } = await render(CapturePopover, {
			group: makeGroup(),
			ocr: makeOcr(),
			actions: makeActions({ onChangeModel, onRerun })
		});

		await expect.element(page.getByText('Global', { exact: true })).toBeVisible();
		await expect.poll(() => container.querySelector('.katex-box .katex')).not.toBeNull();
		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		const textarea = page.getByRole('textbox', { name: 'LaTeX source' });
		const rerunBtn = page.getByRole('button', { name: 'Re-run OCR with selected model' });
		await expect.element(select).toHaveValue('');
		await expect.element(rerunBtn).not.toHaveClass('pending');

		await select.selectOptions('ollama');
		expect(onChangeModel).not.toHaveBeenCalled();
		expect(onRerun).not.toHaveBeenCalled();
		await expect.element(textarea).toBeVisible();
		await expect.element(rerunBtn).toHaveClass('pending');

		// Selecting back to committed value clears pending state without calling onChangeModel
		await select.selectOptions('');
		await expect.element(rerunBtn).not.toHaveClass('pending');
		await rerunBtn.click();
		expect(onChangeModel).not.toHaveBeenCalled();
		expect(onRerun).toHaveBeenCalledTimes(1);

		// Staging and clicking the adjacent button commits override and calls onRerun
		onRerun.mockClear();
		await select.selectOptions('ollama');
		await expect.element(rerunBtn).toHaveClass('pending');
		await rerunBtn.click();
		expect(onChangeModel).toHaveBeenCalledTimes(1);
		expect(onChangeModel).toHaveBeenCalledWith({ providerId: 'ollama' });
		expect(onRerun).toHaveBeenCalledTimes(1);
		await expect.element(rerunBtn).not.toHaveClass('pending');
	});

	it('shows This capture badge when overridden, resets to null on header Re-run OCR, and resets pending state on external updates', async () => {
		const onChangeModel = vi.fn();
		const onRerun = vi.fn();

		const baseProps = {
			group: makeGroup({
				modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' }
			}),
			ocr: makeOcr(),
			actions: makeActions({ onChangeModel, onRerun })
		};
		const view = await render(CapturePopover, baseProps);

		await expect.element(page.getByText('This capture', { exact: true })).toBeVisible();
		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		const adjacentRerun = page.getByRole('button', { name: 'Re-run OCR with selected model' });
		await expect.element(select).toHaveValue('onnx-worker:texify');

		// Select Default ("") -> staged, not committed until Re-run OCR
		await select.selectOptions('');
		expect(onChangeModel).not.toHaveBeenCalled();
		expect(onRerun).not.toHaveBeenCalled();
		await expect.element(adjacentRerun).toHaveClass('pending');

		// Header Re-run OCR commits null reset and calls onRerun
		await page.getByRole('button', { name: 'Re-run OCR', exact: true }).click();
		expect(onChangeModel).toHaveBeenCalledWith(null);
		expect(onRerun).toHaveBeenCalledTimes(1);
		await expect.element(adjacentRerun).not.toHaveClass('pending');

		// Stage a model, then update group.modelOverride externally -> pending clears
		await select.selectOptions('ollama');
		await expect.element(adjacentRerun).toHaveClass('pending');
		await view.rerender({
			...baseProps,
			group: makeGroup({ modelOverride: { providerId: 'byok' } })
		});
		await expect.element(select).toHaveValue('byok');
		await expect.element(adjacentRerun).not.toHaveClass('pending');

		// Stage a model, then change group.id externally -> pending clears
		await select.selectOptions('ollama');
		await expect.element(adjacentRerun).toHaveClass('pending');
		await view.rerender({
			...baseProps,
			group: makeGroup({ id: 'cap-2', modelOverride: null })
		});
		await expect.element(select).toHaveValue('');
		await expect.element(adjacentRerun).not.toHaveClass('pending');
	});

	it('disables the adjacent Re-run button while recognizing and stages selection without calling onChangeModel', async () => {
		const onChangeModel = vi.fn();
		const onRerun = vi.fn();

		await render(CapturePopover, {
			group: makeGroup({ isRecognizing: true }),
			ocr: makeOcr(),
			actions: makeActions({ onChangeModel, onRerun })
		});

		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		const rerunBtn = page.getByRole('button', { name: 'Re-run OCR with selected model' });
		await expect.element(rerunBtn).toBeDisabled();

		await select.selectOptions('ollama');
		expect(onChangeModel).not.toHaveBeenCalled();
		expect(onRerun).not.toHaveBeenCalled();
		await expect.element(rerunBtn).toHaveClass('pending');
		await expect.element(rerunBtn).toBeDisabled();
	});

	it('links progress element to status text and announces OCR errors assertively', async () => {
		const recognizingRender = await render(CapturePopover, {
			group: makeGroup({
				isRecognizing: true,
				ocrProgress: { status: 'loading', message: 'Downloading weights…', progress: 42 }
			}),
			ocr: makeOcr('Pix2Text MFR 1.5'),
			actions: makeActions()
		});

		const progress = recognizingRender.container.querySelector('progress');
		const status = recognizingRender.container.querySelector('.status');
		expect(progress).not.toBeNull();
		expect(status).not.toBeNull();
		expect(progress?.getAttribute('aria-labelledby')).toBe(status?.id);
		await expect.poll(() => announcer.politeMessage).toBe('Downloading weights…');
		await recognizingRender.unmount();

		await render(CapturePopover, {
			group: makeGroup({ isRecognizing: false, ocrError: 'Model load failed' }),
			ocr: makeOcr('Pix2Text MFR 1.5'),
			actions: makeActions()
		});

		await expect.element(page.getByRole('alert')).toHaveTextContent('Model load failed');
		await expect.poll(() => announcer.assertiveMessage).toBe('OCR error: Model load failed');
	});

	it('calls renderKatexResultSync once per LaTeX edit instead of twice', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexResultSync);
		renderKatexSpy.mockClear();

		const baseProps = {
			group: makeGroup({ latex: 'x^2 + 1' }),
			ocr: makeOcr(),
			actions: makeActions()
		};

		const view = await render(CapturePopover, baseProps);
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith('x^2 + 1');

		renderKatexSpy.mockClear();
		await view.rerender({ ...baseProps, group: makeGroup({ latex: '\\frac{a}{b}' }) });
		expect(renderKatexSpy).toHaveBeenCalledTimes(1);
		expect(renderKatexSpy).toHaveBeenCalledWith('\\frac{a}{b}');
		expect(view.container.querySelector('.katex-box .katex')).not.toBeNull();
	});

	it('renders an accessible parse error state and wires aria-invalid and aria-describedby on the LaTeX textarea', async () => {
		await loadKatex();
		const baseProps = {
			group: makeGroup({ latex: '\\frac{1}{' }),
			ocr: makeOcr(),
			actions: makeActions()
		};

		const view = await render(CapturePopover, baseProps);
		const errorBlock = view.container.querySelector<HTMLElement>('.math-error');
		expect(errorBlock).not.toBeNull();
		expect(errorBlock?.getAttribute('role')).toBeNull();
		expect(errorBlock?.querySelector('svg')).not.toBeNull();
		await expect.element(page.getByText('LaTeX parse error')).toBeVisible();

		const textarea = page.getByRole('textbox', { name: 'LaTeX source' });
		await expect.element(textarea).toHaveAttribute('aria-invalid', 'true');
		await expect.element(textarea).toHaveAttribute('aria-describedby', errorBlock!.id);

		await view.rerender({ ...baseProps, group: makeGroup({ latex: 'x + 1' }) });
		await expect.poll(() => view.container.querySelector('.math-error')).toBeNull();
		expect(textarea.element().hasAttribute('aria-invalid')).toBe(false);
		expect(textarea.element().hasAttribute('aria-describedby')).toBe(false);
	});

	it('associates a persistent visible label with the LaTeX textarea and indexes docked controls when captureIndex is provided', async () => {
		const { container } = await render(CapturePopover, {
			group: makeGroup({ latex: 'a^2 + b^2 = c^2' }),
			captureIndex: 2,
			ocr: makeOcr(),
			actions: makeActions()
		});

		await expect.element(page.getByText('Capture 2', { exact: true })).toBeVisible();
		await expect.element(page.getByRole('group', { name: 'Capture 2 actions' })).toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Re-run OCR for capture 2', exact: true }))
			.toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Re-run OCR for capture 2 with selected model' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('button', { name: 'Copy capture 2 for LLM' }))
			.toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Delete capture 2' })).toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Close capture 2' })).toBeVisible();
		await expect
			.element(page.getByRole('combobox', { name: 'OCR model for capture 2' }))
			.toBeVisible();
		await expect
			.element(page.getByRole('region', { name: 'Rendered math formula for capture 2' }))
			.toBeVisible();

		const textarea = page.getByRole('textbox', { name: 'LaTeX source for capture 2' });
		await expect.element(textarea).toBeVisible();
		await expect.element(textarea).toHaveValue('a^2 + b^2 = c^2');
		const label = container.querySelector<HTMLLabelElement>('label.ui-field-label');
		expect(label).not.toBeNull();
		expect(label?.htmlFor).toBe(textarea.element().id);
		await expect
			.element(page.getByText('LaTeX source for capture 2', { exact: true }))
			.toBeVisible();
	});

	it('exposes Alt+ArrowUp and Alt+ArrowDown via aria-keyshortcuts on reorder buttons', async () => {
		await render(CapturePopover, {
			group: makeGroup(),
			captureIndex: 2,
			reorder: { isFirst: false, isLast: false, onMove: vi.fn() },
			ocr: makeOcr(),
			actions: makeActions()
		});

		await expect
			.element(page.getByRole('button', { name: 'Move capture 2 up' }))
			.toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowUp');
		await expect
			.element(page.getByRole('button', { name: 'Move capture 2 down' }))
			.toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowDown');
	});
});
