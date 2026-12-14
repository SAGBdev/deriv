const UNICODE_LATEX_MAP: Record<string, string> = {
	'−': '-',
	'–': '-',
	'×': '\\times',
	'÷': '\\div',
	'·': '\\cdot',
	'±': '\\pm',
	'∓': '\\mp',
	'≤': '\\leq',
	'≥': '\\geq',
	'≠': '\\neq',
	'≈': '\\approx',
	'≡': '\\equiv',
	'∞': '\\infty',
	'∑': '\\sum',
	'∏': '\\prod',
	'∫': '\\int',
	'∂': '\\partial',
	'∇': '\\nabla',
	'√': '\\sqrt',
	'∈': '\\in',
	'∉': '\\notin',
	'⊂': '\\subset',
	'⊆': '\\subseteq',
	'∪': '\\cup',
	'∩': '\\cap',
	'→': '\\to',
	'⇒': '\\Rightarrow',
	'⇔': '\\Leftrightarrow',
	'∀': '\\forall',
	'∃': '\\exists',
	α: '\\alpha',
	β: '\\beta',
	γ: '\\gamma',
	δ: '\\delta',
	ε: '\\epsilon',
	ζ: '\\zeta',
	η: '\\eta',
	θ: '\\theta',
	ι: '\\iota',
	κ: '\\kappa',
	λ: '\\lambda',
	μ: '\\mu',
	ν: '\\nu',
	ξ: '\\xi',
	π: '\\pi',
	ρ: '\\rho',
	σ: '\\sigma',
	τ: '\\tau',
	υ: '\\upsilon',
	φ: '\\phi',
	χ: '\\chi',
	ψ: '\\psi',
	ω: '\\omega',
	Γ: '\\Gamma',
	Δ: '\\Delta',
	Θ: '\\Theta',
	Λ: '\\Lambda',
	Ξ: '\\Xi',
	Π: '\\Pi',
	Σ: '\\Sigma',
	Φ: '\\Phi',
	Ψ: '\\Psi',
	Ω: '\\Omega',
	'⁰': '^0',
	'¹': '^1',
	'²': '^2',
	'³': '^3',
	'⁴': '^4',
	'⁵': '^5',
	'⁶': '^6',
	'⁷': '^7',
	'⁸': '^8',
	'⁹': '^9',
	'₀': '_0',
	'₁': '_1',
	'₂': '_2',
	'₃': '_3',
	'₄': '_4',
	'₅': '_5',
	'₆': '_6',
	'₇': '_7',
	'₈': '_8',
	'₉': '_9'
};

const UNICODE_REGEX = new RegExp(`[${Object.keys(UNICODE_LATEX_MAP).join('')}]`, 'g');

function normalizeUnicodeMath(text: string): string {
	return text.replace(UNICODE_REGEX, (ch, offset: number, full: string) => {
		const mapped = UNICODE_LATEX_MAP[ch] ?? ch;
		if (mapped.startsWith('\\')) {
			const nextChar = full[offset + ch.length] ?? '';
			if (/[A-Za-z]/.test(nextChar)) {
				return `${mapped} `;
			}
		}
		return mapped;
	});
}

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

	return normalizeUnicodeMath(text);
}

export function formatForLlm(latex: string): string {
	const cleaned = cleanLatexOutput(latex);
	return `$$\n${cleaned}\n$$`;
}
