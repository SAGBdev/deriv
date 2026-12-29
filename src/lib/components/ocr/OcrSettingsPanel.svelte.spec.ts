import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { resetAnnouncer } from '#lib/a11y/announcer.svelte.ts';
import LiveAnnouncer from '#lib/components/ui/LiveAnnouncer.svelte';
import OcrSettingsPanel from './OcrSettingsPanel.svelte';
import { OnnxModelCacheStore } from '#lib/ocr/cache-store.svelte.ts';
import { ONNX_MODEL_PRESETS } from '#lib/ocr/onnx.ts';
import { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';

describe('OcrSettingsPanel', () => {
	const originalCaches = globalThis.caches;

	beforeEach(() => {
		localStorage.clear();
		resetAnnouncer();
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'caches', {
			value: originalCaches,
			configurable: true,
			writable: true
		});
	});

	it('displays the active window origin in Ollama CORS guidance instead of wildcard', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();
		settings.setProviderId('ollama');

		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

		const note = document.querySelector('#ocr-settings-panel p.ui-note');
		expect(note).not.toBeNull();
		const text = note?.textContent ?? '';
		expect(text).toContain(`OLLAMA_ORIGINS="${window.location.origin}"`);
		expect(text).not.toContain('OLLAMA_ORIGINS="*"');
	});

	it('renders ONNX model radio options with cached badge, live summary, and flush button state', async () => {
		const cachedPreset = ONNX_MODEL_PRESETS[0];
		const mockCache = {
			keys: vi.fn().mockResolvedValue([
				{
					url: `https://huggingface.co/${cachedPreset.modelId}/resolve/main/encoder_model.onnx`
				} as Request
			]),
			match: vi.fn().mockResolvedValue({
				headers: new Headers({ 'content-length': String(73 * 1024 * 1024) })
			})
		};

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockResolvedValue(['transformers-cache']),
				open: vi.fn().mockResolvedValue(mockCache),
				delete: vi.fn().mockResolvedValue(true)
			},
			configurable: true,
			writable: true
		});

		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();
		await cache.refreshCacheStatus();

		const onFlushCache = vi.fn();
		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache,
			onClose: vi.fn()
		});

		const radios = document.querySelectorAll(
			'#ocr-settings-panel .model-radio-list [role="radio"]'
		);
		expect(radios.length).toBe(ONNX_MODEL_PRESETS.length);
		expect(radios[0]?.textContent).toContain('Cached');
		expect(radios[0]?.textContent).toContain('73 MB');
		expect(radios[1]?.textContent).toContain(ONNX_MODEL_PRESETS[1].sizeHint);

		const note = document.querySelector('#ocr-settings-panel .ui-row p.note');
		expect(note?.textContent).toContain('1 of 4 models cached in browser');
		expect(note?.textContent).toContain('Ready offline');

		const flushBtn = document.querySelector<HTMLButtonElement>(
			'#ocr-settings-panel button.flush-cache-btn'
		);
		expect(flushBtn?.disabled).toBe(false);
		flushBtn?.click();
		expect(onFlushCache).toHaveBeenCalledTimes(1);
	});

	it('falls back to preset.sizeHint on the cached badge when content-length is unavailable', async () => {
		const cachedPreset = ONNX_MODEL_PRESETS[0];
		const mockCache = {
			keys: vi.fn().mockResolvedValue([
				{
					url: `https://huggingface.co/${cachedPreset.modelId}/resolve/main/encoder_model.onnx`
				} as Request
			]),
			match: vi.fn().mockResolvedValue({
				headers: new Headers()
			})
		};

		Object.defineProperty(globalThis, 'caches', {
			value: {
				keys: vi.fn().mockResolvedValue(['transformers-cache']),
				open: vi.fn().mockResolvedValue(mockCache),
				delete: vi.fn().mockResolvedValue(true)
			},
			configurable: true,
			writable: true
		});

		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();
		await cache.refreshCacheStatus();

		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

		const firstRadio = document.querySelector(
			'#ocr-settings-panel .model-radio-list [role="radio"]'
		);
		expect(firstRadio?.textContent).toContain('Cached');
		expect(firstRadio?.textContent).toContain(cachedPreset.sizeHint);
	});

	it('shows a heavy-model warning when TexTeller 3 fp16 is selected, links it via aria-describedby, and announces changes', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();
		settings.setOnnxPresetId('texteller3');
		const textellerWarning = ONNX_MODEL_PRESETS.find((p) => p.id === 'texteller3')?.warning ?? '';

		await render(LiveAnnouncer);
		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

		const modelGroup = document.querySelector<HTMLElement>(
			'#ocr-settings-panel .model-radio-list[role="radiogroup"]'
		);
		const warning = document.querySelector('#ocr-settings-panel #onnx-model-warning');
		expect(modelGroup?.getAttribute('aria-describedby')).toBe('onnx-model-warning');
		expect(warning?.getAttribute('role')).toBe('note');
		expect(warning?.textContent).toContain('630 MB');
		expect(warning?.textContent).toContain('highest accuracy');
		// Persisted selection on mount must not trigger an unsolicited announcement
		await expect.element(page.getByRole('status')).toHaveTextContent('');

		const modelRadios = document.querySelectorAll<HTMLButtonElement>(
			'#ocr-settings-panel .model-radio-list [role="radio"]'
		);
		modelRadios[0]?.click();
		await vi.waitFor(() => {
			expect(document.querySelector('#ocr-settings-panel #onnx-model-warning')).toBeNull();
			expect(modelGroup?.hasAttribute('aria-describedby')).toBe(false);
		});

		// Clicking the already-selected lighter preset stays quiet
		modelRadios[0]?.click();
		await expect.element(page.getByRole('status')).toHaveTextContent('');

		// Selecting TexTeller 3 fp16 via roving ArrowUp restores aria-describedby and announces warning
		modelRadios[0]?.focus();
		await userEvent.keyboard('{ArrowUp}');
		await vi.waitFor(() => {
			expect(settings.onnxPresetId).toBe('texteller3');
			expect(modelGroup?.getAttribute('aria-describedby')).toBe('onnx-model-warning');
		});
		await expect.element(page.getByRole('status')).toHaveTextContent(textellerWarning);
	});

	it('renders the execution backend toggle with aria-describedby, persists changes, and announces hint updates', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();

		const protoGpuDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'gpu');
		const ownGpuDesc = Object.getOwnPropertyDescriptor(navigator, 'gpu');
		const restoreGpu = () => {
			if (ownGpuDesc) {
				Object.defineProperty(navigator, 'gpu', ownGpuDesc);
			}
			if (protoGpuDesc) {
				Object.defineProperty(Navigator.prototype, 'gpu', protoGpuDesc);
			}
		};

		try {
			if (ownGpuDesc?.configurable) {
				Reflect.deleteProperty(navigator, 'gpu');
			}
			if (protoGpuDesc?.configurable) {
				Reflect.deleteProperty(Navigator.prototype, 'gpu');
			}

			await render(LiveAnnouncer);
			await render(OcrSettingsPanel, {
				settings,
				cache,
				onFlushCache: vi.fn(),
				onClose: vi.fn()
			});

			const deviceGroup = document.querySelector<HTMLElement>(
				'#ocr-settings-panel [aria-labelledby="onnx-device-label"][role="radiogroup"]'
			);
			const deviceHint = document.querySelector<HTMLElement>(
				'#ocr-settings-panel #onnx-device-hint'
			);
			expect(deviceGroup?.getAttribute('aria-describedby')).toBe('onnx-device-hint');
			expect(deviceHint?.textContent).toBe(
				'Uses WebGPU for fp16/fp32 models when supported, with automatic WASM fallback.'
			);
			await expect.element(page.getByRole('status')).toHaveTextContent('');

			const deviceRadios = document.querySelectorAll<HTMLButtonElement>(
				'#ocr-settings-panel [aria-labelledby="onnx-device-label"] [role="radio"]'
			);
			expect(deviceRadios.length).toBe(3);
			expect(deviceRadios[0]?.getAttribute('aria-checked')).toBe('true');

			deviceRadios[2]?.click();
			await vi.waitFor(() => {
				expect(settings.onnxDevicePreference).toBe('wasm');
				expect(deviceRadios[2]?.getAttribute('aria-checked')).toBe('true');
			});
			await expect
				.element(page.getByRole('status'))
				.toHaveTextContent('Forces CPU execution via WebAssembly.');

			const reloaded = new OcrSettingsStore();
			expect(reloaded.onnxDevicePreference).toBe('wasm');

			// Roving ArrowLeft from WASM selects WebGPU and announces fallback when navigator.gpu is absent
			deviceRadios[2]?.focus();
			await userEvent.keyboard('{ArrowLeft}');
			await vi.waitFor(() => {
				expect(settings.onnxDevicePreference).toBe('webgpu');
			});
			const expectedWebGpuHint =
				'gpu' in navigator
					? 'Prefers WebGPU acceleration with automatic WASM fallback.'
					: 'WebGPU is unavailable in this browser; falls back to WASM.';
			expect(deviceHint?.textContent).toBe(expectedWebGpuHint);
			await expect.element(page.getByRole('status')).toHaveTextContent(expectedWebGpuHint);

			// Selecting WebGPU again does not re-announce
			resetAnnouncer();
			deviceRadios[1]?.click();
			await expect.element(page.getByRole('status')).toHaveTextContent('');
		} finally {
			restoreGpu();
		}
	});

	it('switches BYOK vendors, updates API key placeholder, and clears the previous key', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();
		settings.setProviderId('byok');
		settings.setByokApiKey('AIza-test');

		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

		const vendorRadios = document.querySelectorAll<HTMLButtonElement>(
			'#ocr-settings-panel [aria-labelledby="byok-vendor-label"] [role="radio"]'
		);
		expect(vendorRadios.length).toBe(2);
		const keyInput = document.querySelector<HTMLInputElement>(
			'#ocr-settings-panel input[type="password"]'
		);
		expect(keyInput?.placeholder).toBe('AIza…');

		vendorRadios[1]?.click();
		await vi.waitFor(() => {
			expect(settings.byokVendor).toBe('openai');
			expect(settings.byokApiKey).toBe('');
			expect(keyInput?.placeholder).toBe('sk-…');
		});
	});

	it('renders the About & Privacy section with version, GitHub source link, and privacy summary', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();

		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

		const about = document.querySelector('#ocr-settings-panel section[aria-label="About Deriv"]');
		expect(about).not.toBeNull();
		expect(about?.textContent).toContain(`Deriv v${__APP_VERSION__}`);
		expect(about?.textContent).toContain('AGPL-3.0');
		expect(about?.textContent).toContain('Canvas data and API keys stay in this browser.');

		const link = about?.querySelector<HTMLAnchorElement>('a.about-link');
		expect(link?.getAttribute('href')).toBe('https://github.com/SAGBdev/deriv');
		expect(link?.getAttribute('target')).toBe('_blank');
		expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
	});
});
