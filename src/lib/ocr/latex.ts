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

export const MATH_OCR_PROMPT =
	'Transcribe the handwritten or printed mathematical expression or derivation in this image into clean LaTeX. For multi-line derivations, use \\begin{aligned}...\\end{aligned} and align rows with & before the main relation (e.g. &=). Return ONLY the LaTeX without explanation or markdown code fences.';

const ALIGN_ENV_REGEX = /\\(begin|end)\{(?:align\*?|eqnarray\*?)\}/g;

const RELATION_REGEX =
	/(?<!\\)(?:\\(?:approx|equiv|simeq|cong|neq|ne|leq|le|geq|ge|implies|Rightarrow|iff|Leftrightarrow|propto)(?![A-Za-z])|=)/;

interface RowPart {
	content: string;
	separator: string;
}

function readEnvName(text: string, start: number): { name: string; end: number } | null {
	if (text[start] !== '{') return null;
	const close = text.indexOf('}', start + 1);
	if (close === -1) return null;
	return { name: text.slice(start + 1, close).trim(), end: close + 1 };
}

function splitTopLevelRows(text: string): RowPart[] {
	const parts: RowPart[] = [];
	let rowStart = 0;
	let envDepth = 0;
	let braceDepth = 0;
	let i = 0;

	while (i < text.length) {
		const ch = text[i];

		if (ch === '\\') {
			const next = text[i + 1];

			if (next === '\\' && envDepth === 0 && braceDepth === 0) {
				let sepEnd = i + 2;
				// Preserve optional vertical spacing argument like \\[4pt]
				let wsEnd = sepEnd;
				while (wsEnd < text.length && /[ \t]/.test(text[wsEnd])) wsEnd++;
				if (text[wsEnd] === '[') {
					const closeBracket = text.indexOf(']', wsEnd + 1);
					if (closeBracket !== -1) {
						sepEnd = closeBracket + 1;
					}
				}
				parts.push({
					content: text.slice(rowStart, i),
					separator: text.slice(i, sepEnd).replace(/\s+/g, '')
				});
				rowStart = sepEnd;
				i = sepEnd;
				continue;
			}

			if (text.startsWith('\\begin{', i)) {
				const env = readEnvName(text, i + 6);
				if (env) {
					envDepth++;
					i = env.end;
					continue;
				}
			} else if (text.startsWith('\\end{', i)) {
				const env = readEnvName(text, i + 4);
				if (env) {
					envDepth = Math.max(0, envDepth - 1);
					i = env.end;
					continue;
				}
			}

			// Skip escaped single character (e.g. \{, \}, \&, \\)
			i += next !== undefined ? 2 : 1;
			continue;
		}

		if (ch === '{') braceDepth++;
		else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);

		i++;
	}

	parts.push({
		content: text.slice(rowStart),
		separator: ''
	});

	return parts;
}

function hasTopLevelAmpersand(row: string): boolean {
	let envDepth = 0;
	let braceDepth = 0;
	let i = 0;

	while (i < row.length) {
		const ch = row[i];
		if (ch === '\\') {
			if (row.startsWith('\\begin{', i)) {
				const env = readEnvName(row, i + 6);
				if (env) {
					envDepth++;
					i = env.end;
					continue;
				}
			} else if (row.startsWith('\\end{', i)) {
				const env = readEnvName(row, i + 4);
				if (env) {
					envDepth = Math.max(0, envDepth - 1);
					i = env.end;
					continue;
				}
			}
			i += i + 1 < row.length ? 2 : 1;
			continue;
		}

		if (ch === '{') braceDepth++;
		else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
		else if (ch === '&' && envDepth === 0 && braceDepth === 0) return true;

		i++;
	}

	return false;
}

function insertTopLevelAlignmentAnchor(row: string): string {
	let envDepth = 0;
	let braceDepth = 0;
	let i = 0;

	while (i < row.length) {
		const ch = row[i];
		if (ch === '\\') {
			if (row.startsWith('\\begin{', i)) {
				const env = readEnvName(row, i + 6);
				if (env) {
					envDepth++;
					i = env.end;
					continue;
				}
			} else if (row.startsWith('\\end{', i)) {
				const env = readEnvName(row, i + 4);
				if (env) {
					envDepth = Math.max(0, envDepth - 1);
					i = env.end;
					continue;
				}
			}

			if (envDepth === 0 && braceDepth === 0) {
				const slice = row.slice(i);
				const match = slice.match(RELATION_REGEX);
				if (match && match.index === 0) {
					const before = row.slice(0, i).trimEnd();
					const after = row.slice(i);
					return before ? `${before} &${after}` : `&${after}`;
				}
			}

			i += i + 1 < row.length ? 2 : 1;
			continue;
		}

		if (ch === '{') braceDepth++;
		else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
		else if (ch === '=' && envDepth === 0 && braceDepth === 0) {
			const before = row.slice(0, i).trimEnd();
			const after = row.slice(i);
			return before ? `${before} &${after}` : `&${after}`;
		}

		i++;
	}

	return row;
}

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
		const content = needsAnchor ? insertTopLevelAlignmentAnchor(row.content) : row.content;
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

	return normalizeLatexAlignment(normalizeUnicodeMath(text));
}

export function formatForLlm(latex: string): string {
	const cleaned = cleanLatexOutput(latex);
	return `$$\n${cleaned}\n$$`;
}
