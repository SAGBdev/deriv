import {
	clearModelCaches,
	inspectModelCaches,
	type ClearCacheResult,
	type ModelCacheEntry
} from '#lib/ocr/cache.ts';
import { ONNX_MODEL_PRESETS, type OnnxModelPreset } from '#lib/ocr/metadata.ts';
import type { OcrModelSelection } from '#lib/ocr/types.ts';
import type { ToastTone } from '#lib/ui/toast.svelte.ts';

export interface ActiveOnnxCacheStatus {
	presetId: string;
	name: string;
	sizeHint: string;
	cached: boolean;
	bytes: number;
	checked: boolean;
	supported: boolean;
}

export type ActiveModelCacheState = 'cached' | 'uncached' | null;

function createEmptyCacheEntries(
	presets: readonly OnnxModelPreset[]
): Record<string, ModelCacheEntry> {
	const entries: Record<string, ModelCacheEntry> = {};
	for (const preset of presets) {
		entries[preset.id] = { cached: false, bytes: 0, fileCount: 0 };
	}
	return entries;
}

export interface FlushCacheToast {
	message: string;
	tone: ToastTone;
}

export function formatFlushCacheToast(result: ClearCacheResult): FlushCacheToast {
	if (!result.supported) {
		return { message: 'Cache API unavailable on this origin', tone: 'error' };
	}
	if (result.deletedCaches.length === 0) {
		return { message: 'Model cache is already empty', tone: 'status' };
	}
	return {
		message: `Flushed ${result.deletedCaches.length} model cache${result.deletedCaches.length > 1 ? 's' : ''}`,
		tone: 'status'
	};
}

export class OnnxModelCacheStore {
	private readonly presets: readonly OnnxModelPreset[];
	cacheSupported = $state<boolean>(typeof caches !== 'undefined');
	cacheChecked = $state<boolean>(false);
	modelCacheEntries = $state<Record<string, ModelCacheEntry>>({});

	private pendingCacheRefresh: Promise<void> | null = null;
	private cacheRefreshSeq = 0;

	readonly cachedModelCount = $derived.by(() => {
		let count = 0;
		for (const preset of this.presets) {
			if (this.modelCacheEntries[preset.id]?.cached) {
				count += 1;
			}
		}
		return count;
	});

	readonly totalCachedBytes = $derived.by(() => {
		let total = 0;
		for (const preset of this.presets) {
			const entry = this.modelCacheEntries[preset.id];
			if (entry?.cached) {
				total += entry.bytes;
			}
		}
		return total;
	});

	constructor(presets: readonly OnnxModelPreset[] = ONNX_MODEL_PRESETS) {
		this.presets = presets;
		this.modelCacheEntries = createEmptyCacheEntries(presets);
		if (typeof caches !== 'undefined') {
			void this.refreshCacheStatus();
		}
	}

	isPresetCached(presetId: string): boolean {
		return this.modelCacheEntries[presetId]?.cached ?? false;
	}

	getPresetCacheEntry(presetId: string): ModelCacheEntry | null {
		return this.modelCacheEntries[presetId] ?? null;
	}

	getActiveOnnxCacheStatus(
		selection: OcrModelSelection,
		selectedPreset: OnnxModelPreset
	): ActiveOnnxCacheStatus | null {
		if (selection.providerId !== 'onnx-worker') return null;
		const entry = this.modelCacheEntries[selectedPreset.id];
		return {
			presetId: selectedPreset.id,
			name: selectedPreset.name,
			sizeHint: selectedPreset.sizeHint,
			cached: entry?.cached ?? false,
			bytes: entry?.bytes ?? 0,
			checked: this.cacheChecked,
			supported: this.cacheSupported
		};
	}

	getActiveModelCacheState(
		selection: OcrModelSelection,
		selectedPreset: OnnxModelPreset
	): ActiveModelCacheState {
		const status = this.getActiveOnnxCacheStatus(selection, selectedPreset);
		if (!status || !status.supported || !status.checked) return null;
		return status.cached ? 'cached' : 'uncached';
	}

	refreshCacheStatus(options?: { force?: boolean }): Promise<void> {
		if (!options?.force && this.pendingCacheRefresh) {
			return this.pendingCacheRefresh;
		}
		const seq = ++this.cacheRefreshSeq;
		const refreshPromise = inspectModelCaches(this.presets)
			.then((snapshot) => {
				if (seq !== this.cacheRefreshSeq) return;
				this.cacheSupported = snapshot.supported;
				this.modelCacheEntries = snapshot.entries;
				this.cacheChecked = true;
			})
			.finally(() => {
				if (this.pendingCacheRefresh === refreshPromise) {
					this.pendingCacheRefresh = null;
				}
			});
		this.pendingCacheRefresh = refreshPromise;
		return refreshPromise;
	}

	refreshIfUncached(selection: OcrModelSelection): void {
		if (
			selection.providerId === 'onnx-worker' &&
			!(this.cacheChecked && this.isPresetCached(selection.onnxPresetId))
		) {
			void this.refreshCacheStatus();
		}
	}

	async flushCache(): Promise<ClearCacheResult> {
		const result = await clearModelCaches();
		this.modelCacheEntries = createEmptyCacheEntries(this.presets);
		await this.refreshCacheStatus({ force: true });
		return result;
	}
}
