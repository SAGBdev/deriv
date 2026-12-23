import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleLoader } from './samples.svelte';
import type { SampleMathImage } from './samples';

const SAMPLE_A: SampleMathImage = {
	id: 'a',
	label: 'Sample A',
	caption: 'A',
	src: '/samples/a.png',
	fileName: 'a.png'
};

const SAMPLE_B: SampleMathImage = {
	id: 'b',
	label: 'Sample B',
	caption: 'B',
	src: '/samples/b.png',
	fileName: 'b.png'
};

describe('SampleLoader', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('blocks overlapping fetches while a sample is already loading', async () => {
		let resolveFetch!: (response: Response) => void;
		const fetchMock = vi.fn(
			() =>
				new Promise<Response>((resolve) => {
					resolveFetch = resolve;
				})
		);
		vi.stubGlobal('fetch', fetchMock);

		const loader = new SampleLoader();
		const onLoaded = vi.fn().mockResolvedValue(undefined);

		const first = loader.load(SAMPLE_A, onLoaded);
		expect(loader.loadingSampleId).toBe('a');

		const second = await loader.load(SAMPLE_B, onLoaded);
		expect(second).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(1);

		resolveFetch(new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 }));
		expect(await first).toBe(true);
		expect(loader.loadingSampleId).toBeNull();
		expect(onLoaded).toHaveBeenCalledTimes(1);
	});

	it('resets loadingSampleId and returns false on fetch failure', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));

		const loader = new SampleLoader();
		const onLoaded = vi.fn().mockResolvedValue(undefined);

		expect(await loader.load(SAMPLE_A, onLoaded)).toBe(false);
		expect(loader.loadingSampleId).toBeNull();
		expect(onLoaded).not.toHaveBeenCalled();
	});
});
