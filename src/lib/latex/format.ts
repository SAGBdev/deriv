import {
	hasTopLevelAmpersand,
	insertAlignmentMarker,
	readEnvName,
	splitTopLevelRows
} from './alignment.ts';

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

const UNICODE_SUPER_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const UNICODE_SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const UNICODE_SUPER_RUN_REGEX = new RegExp(`[${UNICODE_SUPER_DIGITS}]{2,}`, 'g');
const UNICODE_SUB_RUN_REGEX = new RegExp(`[${UNICODE_SUB_DIGITS}]{2,}`, 'g');
const UNICODE_REGEX = new RegExp(`[${Object.keys(UNICODE_LATEX_MAP).join('')}]`, 'g');

function normalizeUnicodeMath(text: string): string {
	return text
		.replace(
			UNICODE_SUPER_RUN_REGEX,
			(run) => `^{${Array.from(run, (ch) => UNICODE_SUPER_DIGITS.indexOf(ch)).join('')}}`
		)
		.replace(
			UNICODE_SUB_RUN_REGEX,
			(run) => `_{${Array.from(run, (ch) => UNICODE_SUB_DIGITS.indexOf(ch)).join('')}}`
		)
		.replace(UNICODE_REGEX, (ch, offset: number, full: string) => {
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

const ALIGN_ENV_REGEX = /\\(begin|end)\{(?:align\*?|eqnarray\*?)\}/g;

function formatAlignedBody(body: string): string {
	const rawParts = splitTopLevelRows(body);
	const rows = rawParts
		.map((part) => ({
			content: part.content.trim(),
			separator: part.separator
		}))
		.filter((part) => part.content.length > 0);

	if (rows.length === 0) return '';

	const needsAnchor = rows.length > 1 && !rows.some((row) => hasTopLevelAmpersand(row.content));

	const formattedLines = rows.map((row, idx) => {
		const isLast = idx === rows.length - 1;
		const content = needsAnchor ? insertAlignmentMarker(row.content) : row.content;
		const sep = isLast ? '' : ` ${row.separator}`;
		return `  ${content}${sep}`;
	});

	return `\\begin{aligned}\n${formattedLines.join('\n')}\n\\end{aligned}`;
}

function formatAlignedEnvironments(text: string): string {
	let result = '';
	let cursor = 0;

	while (cursor < text.length) {
		const start = text.indexOf('\\begin{aligned}', cursor);
		if (start === -1) {
			result += text.slice(cursor);
			break;
		}

		result += text.slice(cursor, start);
		const bodyStart = start + '\\begin{aligned}'.length;
		let depth = 1;
		let i = bodyStart;
		let foundEnd = -1;

		while (i < text.length) {
			if (text.startsWith('\\begin{', i)) {
				const env = readEnvName(text, i + 6);
				if (env) {
					if (env.name === 'aligned') depth++;
					i = env.end;
					continue;
				}
			} else if (text.startsWith('\\end{', i)) {
				const env = readEnvName(text, i + 4);
				if (env) {
					if (env.name === 'aligned') {
						depth--;
						if (depth === 0) {
							foundEnd = i;
							break;
						}
					}
					i = env.end;
					continue;
				}
			}
			i += text[i] === '\\' && i + 1 < text.length ? 2 : 1;
		}

		if (foundEnd === -1) {
			result += text.slice(start);
			break;
		}

		const body = text.slice(bodyStart, foundEnd);
		result += formatAlignedBody(body);
		cursor = foundEnd + '\\end{aligned}'.length;
	}

	return result;
}

function normalizeLatexAlignment(text: string): string {
	const normalized = text.replace(/\r\n?/g, '\n').replace(ALIGN_ENV_REGEX, '\\$1{aligned}');

	const topLevelParts = splitTopLevelRows(normalized);
	const nonEmptyParts = topLevelParts.filter((part) => part.content.trim().length > 0);
	if (topLevelParts.length > 1 && nonEmptyParts.length > 1) {
		return formatAlignedBody(normalized);
	}

	return formatAlignedEnvironments(normalized);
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
		const inner = text.slice(2, -2);
		if (!inner.includes('$$')) {
			text = inner.trim();
		}
	} else if (text.startsWith('\\[') && text.endsWith('\\]') && text.length >= 4) {
		const inner = text.slice(2, -2);
		if (!inner.includes('\\[') && !inner.includes('\\]')) {
			text = inner.trim();
		}
	} else if (text.startsWith('\\(') && text.endsWith('\\)') && text.length >= 4) {
		const inner = text.slice(2, -2);
		if (!inner.includes('\\(') && !inner.includes('\\)')) {
			text = inner.trim();
		}
	} else if (
		text.startsWith('$') &&
		text.endsWith('$') &&
		!text.startsWith('$$') &&
		text.length >= 2
	) {
		const inner = text.slice(1, -1);
		if (!/(?<!\\)\$/.test(inner)) {
			text = inner.trim();
		}
	}

	return normalizeLatexAlignment(normalizeUnicodeMath(text));
}

function wrapDisplayMath(cleaned: string): string {
	return `$$\n${cleaned}\n$$`;
}

export function formatForLlm(latex: string): string {
	return wrapDisplayMath(cleanLatexOutput(latex));
}

export function formatAllForLlm(expressions: readonly string[]): string {
	return expressions
		.map((raw) => (raw.trim() ? cleanLatexOutput(raw) : ''))
		.filter((cleaned) => cleaned.length > 0)
		.map(wrapDisplayMath)
		.join('\n\n');
}
