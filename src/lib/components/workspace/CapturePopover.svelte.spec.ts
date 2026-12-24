import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announcer, resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import { loadKatex, renderKatexSync } from '#lib/latex/katex.ts';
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

	it('shows Global badge by default and calls onChangeModel with override when changed', async () => {
		const onChangeModel = vi.fn();

		const { container } = await render(CapturePopover, {
			group: makeGroup(),
			ocr: makeOcr(),
			actions: makeActions({ onChangeModel })
		});

		await expect.element(page.getByText('Global', { exact: true })).toBeVisible();
		await expect.poll(() => container.querySelector('.katex-box .katex')).not.toBeNull();
		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		await expect.element(select).toHaveValue('');

		await select.selectOptions('ollama');
		expect(onChangeModel).toHaveBeenCalledWith({ providerId: 'ollama' });
	});

	it('shows This capture badge when overridden and resets to null when Default is selected', async () => {
		const onChangeModel = vi.fn();

		await render(CapturePopover, {
			group: makeGroup({
				modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' }
			}),
			ocr: makeOcr(),
			actions: makeActions({ onChangeModel })
		});

		await expect.element(page.getByText('This capture', { exact: true })).toBeVisible();
		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		await expect.element(select).toHaveValue('onnx-worker:texify');

		await select.selectOptions('');
		expect(onChangeModel).toHaveBeenCalledWith(null);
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

	it('calls renderKatexSync once per LaTeX edit instead of twice', async () => {
		await loadKatex();
		const renderKatexSpy = vi.mocked(renderKatexSync);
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
			.element(page.getByRole('button', { name: 'Re-run OCR for capture 2' }))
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
		const label = container.querySelector<HTMLLabelElement>('label.latex-label');
		expect(label).not.toBeNull();
		expect(label?.htmlFor).toBe(textarea.element().id);
		await expect
			.element(page.getByText('LaTeX source for capture 2', { exact: true }))
			.toBeVisible();
	});
});
