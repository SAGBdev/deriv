import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { describe, expect, it, vi } from 'vitest';
import type { OcrModelOption } from '#lib/ocr/types.ts';
import type { CaptureGroup } from '#lib/workspace/types.ts';
import CapturePopover from './CapturePopover.svelte';

const SAMPLE_OPTIONS: OcrModelOption[] = [
	{
		value: 'onnx-worker:pix2text-mfr-1.5',
		label: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
		group: 'onnx',
		selection: { providerId: 'onnx-worker', onnxPresetId: 'pix2text-mfr-1.5' }
	},
	{
		value: 'onnx-worker:texify',
		label: 'Texify q8 (~240 MB · Multi-line)',
		group: 'onnx',
		selection: { providerId: 'onnx-worker', onnxPresetId: 'texify' }
	},
	{
		value: 'byok',
		label: 'Gemini · gemini-2.5-flash (no key)',
		group: 'providers',
		selection: { providerId: 'byok' }
	},
	{
		value: 'mock',
		label: 'Mock OCR',
		group: 'providers',
		selection: { providerId: 'mock' }
	}
];

function makeGroup(overrides: Partial<CaptureGroup> = {}): CaptureGroup {
	return {
		id: 'cap-1',
		rect: { x: 40, y: 40, width: 200, height: 120 },
		modelLabel: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
		modelOverride: null,
		latex: 'x^2 + 1',
		comment: '',
		ocrNote: null,
		ocrError: null,
		ocrProgress: null,
		isRecognizing: false,
		open: true,
		zoomed: false,
		copied: false,
		...overrides
	};
}

describe('CapturePopover model selector', () => {
	it('shows Global badge by default and calls onChangeModel with override when changed', async () => {
		const onChangeModel = vi.fn();

		await render(CapturePopover, {
			group: makeGroup(),
			camera: { x: 0, y: 0, zoom: 1 },
			stageWidth: 1000,
			stageHeight: 700,
			effectiveMode: 'write',
			activeProviderLabel: 'In-Browser ONNX',
			globalModelSummary: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
			modelOptions: SAMPLE_OPTIONS,
			isTransitioning: false,
			onLatexChange: vi.fn(),
			onChangeModel,
			onDblClick: vi.fn(),
			onRerun: vi.fn(),
			onCopy: vi.fn(),
			onToggleZoom: vi.fn(),
			onDelete: vi.fn(),
			onClose: vi.fn()
		});

		await expect.element(page.getByText('Global', { exact: true })).toBeVisible();
		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		await expect.element(select).toHaveValue('');

		await select.selectOptions('mock');
		expect(onChangeModel).toHaveBeenCalledWith({ providerId: 'mock' });
	});

	it('shows This capture badge when overridden and resets to null when Default is selected', async () => {
		const onChangeModel = vi.fn();

		await render(CapturePopover, {
			group: makeGroup({
				modelOverride: { providerId: 'onnx-worker', onnxPresetId: 'texify' }
			}),
			camera: { x: 0, y: 0, zoom: 1 },
			stageWidth: 1000,
			stageHeight: 700,
			effectiveMode: 'write',
			activeProviderLabel: 'In-Browser ONNX',
			globalModelSummary: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
			modelOptions: SAMPLE_OPTIONS,
			isTransitioning: false,
			onLatexChange: vi.fn(),
			onChangeModel,
			onDblClick: vi.fn(),
			onRerun: vi.fn(),
			onCopy: vi.fn(),
			onToggleZoom: vi.fn(),
			onDelete: vi.fn(),
			onClose: vi.fn()
		});

		await expect.element(page.getByText('This capture', { exact: true })).toBeVisible();
		const select = page.getByRole('combobox', { name: 'OCR model for this capture' });
		await expect.element(select).toHaveValue('onnx-worker:texify');

		await select.selectOptions('');
		expect(onChangeModel).toHaveBeenCalledWith(null);
	});

	it('renders zoomed view as a native modal dialog, moves focus inside, and restores focus on close', async () => {
		const trigger = document.createElement('button');
		trigger.type = 'button';
		trigger.textContent = 'Zoom capture';
		document.body.appendChild(trigger);
		trigger.focus();

		const onToggleZoom = vi.fn();
		const baseProps = {
			camera: { x: 0, y: 0, zoom: 1 },
			stageWidth: 1000,
			stageHeight: 700,
			effectiveMode: 'write' as const,
			activeProviderLabel: 'In-Browser ONNX',
			globalModelSummary: 'Pix2Text MFR 1.5 (~73 MB · Handwritten)',
			modelOptions: SAMPLE_OPTIONS,
			isTransitioning: false,
			onLatexChange: vi.fn(),
			onChangeModel: vi.fn(),
			onDblClick: vi.fn(),
			onRerun: vi.fn(),
			onCopy: vi.fn(),
			onToggleZoom,
			onDelete: vi.fn(),
			onClose: vi.fn()
		};

		const rendered = await render(CapturePopover, {
			...baseProps,
			group: makeGroup({ zoomed: true })
		});

		const dialog = page.getByRole('dialog', { name: 'Captured LaTeX result' });
		await expect.element(dialog).toBeVisible();
		const dialogEl = dialog.element();
		expect(dialogEl.tagName).toBe('DIALOG');
		expect((dialogEl as HTMLDialogElement).open).toBe(true);
		expect(dialogEl.contains(document.activeElement)).toBe(true);

		await page.getByRole('button', { name: 'Exit zoomed view' }).click();
		expect(onToggleZoom).toHaveBeenCalledTimes(1);

		await rendered.rerender({
			...baseProps,
			group: makeGroup({ zoomed: false })
		});
		expect(document.activeElement).toBe(trigger);
		await expect
			.element(page.getByRole('complementary', { name: 'Captured LaTeX result' }))
			.toBeVisible();

		trigger.remove();
	});
});
