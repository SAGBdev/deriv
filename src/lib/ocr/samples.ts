import { asset } from '$app/paths';

export interface SampleMathImage {
	id: string;
	label: string;
	caption: string;
	src: string;
	fileName: string;
}

export const SAMPLE_MATH_IMAGES: readonly SampleMathImage[] = [
	{
		id: 'integral',
		label: 'Gaussian integral',
		caption: 'Integral',
		src: asset('samples/integral.png'),
		fileName: 'sample-integral.png'
	},
	{
		id: 'matrix',
		label: '2×2 determinant',
		caption: 'Matrix',
		src: asset('samples/matrix.png'),
		fileName: 'sample-matrix.png'
	}
];

export async function fetchSampleMathBlob(sample: SampleMathImage): Promise<Blob> {
	const response = await fetch(sample.src);
	if (!response.ok) {
		throw new Error(`Could not load sample image (${response.status})`);
	}
	return response.blob();
}
