export type CanvasDemoExampleId = 'integral' | 'quadratic' | 'derivative';

export const CANVAS_DEMO_LATEX: Readonly<Record<CanvasDemoExampleId, string>> = {
	integral: '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
	quadratic: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
	derivative: '\\frac{d}{dx}\\sin(x^2) = 2x\\cos(x^2)'
};

export const CHAIN_PREVIEW_LATEX = {
	step1: 'f(x) = x^3 - 3x + 2',
	step2: "f'(x) = 3x^2 - 3"
} as const;
