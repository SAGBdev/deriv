declare module 'virtual:landing-katex' {
	export const CANVAS_DEMO_KATEX_HTML: Readonly<
		Record<import('./landing-math.ts').CanvasDemoExampleId, string>
	>;
	export const CHAIN_PREVIEW_KATEX_HTML: {
		readonly step1: string;
		readonly step2: string;
	};
}
