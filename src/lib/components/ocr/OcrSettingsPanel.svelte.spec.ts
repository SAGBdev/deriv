import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import OcrSettingsPanel from './OcrSettingsPanel.svelte';
import { OcrSettingsStore } from '#lib/ocr/settings.svelte.ts';

describe('OcrSettingsPanel', () => {
	it('displays the active window origin in Ollama CORS guidance instead of wildcard', async () => {
		const settings = new OcrSettingsStore();
		settings.setProviderId('ollama');

		await render(OcrSettingsPanel, {
			settings,
			onClose: vi.fn()
		});

		const note = document.querySelector('#ocr-settings-panel p.note');
		expect(note).not.toBeNull();
		const text = note?.textContent ?? '';
		expect(text).toContain(`OLLAMA_ORIGINS="${window.location.origin}"`);
		expect(text).not.toContain('OLLAMA_ORIGINS="*"');
	});
});
