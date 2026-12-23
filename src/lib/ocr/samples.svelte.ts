import { toastStore } from '#lib/ui/toast.svelte.ts';
import { fetchSampleMathBlob, type SampleMathImage } from './samples.ts';

export class SampleLoader {
	loadingSampleId = $state<string | null>(null);

	async load(
		sample: SampleMathImage,
		onLoaded: (blob: Blob, sample: SampleMathImage) => Promise<void> | void
	): Promise<boolean> {
		if (this.loadingSampleId !== null) return false;
		this.loadingSampleId = sample.id;
		try {
			const blob = await fetchSampleMathBlob(sample);
			await onLoaded(blob, sample);
			return true;
		} catch {
			toastStore.show('Could not load sample image', { tone: 'error' });
			return false;
		} finally {
			this.loadingSampleId = null;
		}
	}
}
