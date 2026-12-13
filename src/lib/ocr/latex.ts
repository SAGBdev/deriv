export function cleanLatexOutput(raw: string): string {
	let text = raw.trim();

	// Strip outer markdown fenced code block (```latex ... ``` or ``` ... ```)
	const fenceMatch = text.match(/^```(?:[a-zA-Z0-9_-]*)?\s*\n?([\s\S]*?)\n?```$/);
	if (fenceMatch) {
		text = fenceMatch[1].trim();
	}

	// Strip outer display or inline math delimiters
	if (text.startsWith('$$') && text.endsWith('$$') && text.length >= 4) {
		text = text.slice(2, -2).trim();
	} else if (text.startsWith('\\[') && text.endsWith('\\]') && text.length >= 4) {
		text = text.slice(2, -2).trim();
	} else if (text.startsWith('\\(') && text.endsWith('\\)') && text.length >= 4) {
		text = text.slice(2, -2).trim();
	} else if (
		text.startsWith('$') &&
		text.endsWith('$') &&
		!text.startsWith('$$') &&
		text.length >= 2
	) {
		text = text.slice(1, -1).trim();
	}

	return text;
}

export function formatForLlm(latex: string): string {
	const cleaned = cleanLatexOutput(latex);
	return `$$\n${cleaned}\n$$`;
}
