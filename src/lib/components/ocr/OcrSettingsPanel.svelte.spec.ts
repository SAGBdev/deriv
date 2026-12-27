import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import OcrSettingsPanel from './OcrSettingsPanel.svelte';
import { OnnxModelCacheStore } from '#lib/ocr/cache-store.svelte.ts';
import { ONNX_MODEL_PRESETS } from '#lib/ocr/onnx.ts';
import { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';

describe('OcrSettingsPanel', () => {
	const originalCaches = globalThis.caches;

	beforeEach(() => {
		localStorage.clear();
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

	it('shows a heavy-model warning when TexTeller 3 fp16 is selected and hides it for lighter presets', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();
		settings.setOnnxPresetId('texteller3');

		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

		const warning = document.querySelector('#ocr-settings-panel p.note-warning');
		expect(warning?.textContent).toContain('630 MB');
		expect(warning?.textContent).toContain('highest accuracy');

		const defaultRadio = document.querySelector<HTMLButtonElement>(
			'#ocr-settings-panel .model-radio-list [role="radio"]'
		);
		defaultRadio?.click();
		await vi.waitFor(() => {
			expect(document.querySelector('#ocr-settings-panel p.note-warning')).toBeNull();
		});
	});

	it('renders the execution backend toggle and persists selection changes', async () => {
		const settings = new OcrSettingsStore();
		const cache = new OnnxModelCacheStore();

		await render(OcrSettingsPanel, {
			settings,
			cache,
			onFlushCache: vi.fn(),
			onClose: vi.fn()
		});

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

		const reloaded = new OcrSettingsStore();
		expect(reloaded.onnxDevicePreference).toBe('wasm');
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
});
