export interface RowPart {
	content: string;
	separator: string;
}

export const ALIGN_RELATION_COMMANDS = [
	'longrightarrow',
	'Leftrightarrow',
	'rightarrow',
	'Rightarrow',
	'implies',
	'approx',
	'equiv',
	'simeq',
	'propto',
	'cong',
	'neq',
	'leq',
	'geq',
	'iff',
	'ne',
	'le',
	'ge',
	'to'
] as const;

const ALIGN_RELATION_CHARS = new Set(['=', '<', '>']);

function isAlpha(ch: string): boolean {
	return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

export function readEnvName(text: string, start: number): { name: string; end: number } | null {
	if (text[start] !== '{') return null;
	const close = text.indexOf('}', start + 1);
	if (close === -1) return null;
	return { name: text.slice(start + 1, close).trim(), end: close + 1 };
}

function scanTopLevel(text: string, onToken: (index: number) => number | 'stop' | void): boolean {
	let envDepth = 0;
	let braceDepth = 0;
	let i = 0;

	while (i < text.length) {
		const ch = text[i];

		if (ch === '\\') {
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

			if (envDepth === 0 && braceDepth === 0) {
				const result = onToken(i);
				if (result === 'stop') return true;
				if (typeof result === 'number') {
					i = result;
					continue;
				}
			}

			// Skip control sequence name or escaped single character (e.g. \{, \}, \&, \\)
			let j = i + 1;
			while (j < text.length && isAlpha(text[j])) j++;
			i = j > i + 1 ? j : i + (i + 1 < text.length ? 2 : 1);
			continue;
		}

		if (ch === '{') {
			braceDepth++;
		} else if (ch === '}') {
			braceDepth = Math.max(0, braceDepth - 1);
		} else if (envDepth === 0 && braceDepth === 0) {
			const result = onToken(i);
			if (result === 'stop') return true;
			if (typeof result === 'number') {
				i = result;
				continue;
			}
		}

		i++;
	}

	return false;
}

function isRelationAt(text: string, index: number): boolean {
	const ch = text[index];
	if (ALIGN_RELATION_CHARS.has(ch)) return true;
	if (ch !== '\\') return false;

	for (const cmd of ALIGN_RELATION_COMMANDS) {
		if (text.startsWith(cmd, index + 1)) {
			const after = text[index + 1 + cmd.length];
			if (!after || !isAlpha(after)) {
				return true;
			}
		}
	}

	return false;
}

/**
 * Splits LaTeX on top-level `\\` row breaks (preserving optional `[spacing]` arguments),
 * ignoring breaks inside nested environments or braced groups.
 */
export function splitTopLevelRows(text: string): RowPart[] {
	const parts: RowPart[] = [];
	let rowStart = 0;

	scanTopLevel(text, (i) => {
		if (text[i] !== '\\' || text[i + 1] !== '\\') return;

		let sepEnd = i + 2;
		// Preserve optional vertical spacing argument like \\[4pt]
		let wsEnd = sepEnd;
		while (wsEnd < text.length && (text[wsEnd] === ' ' || text[wsEnd] === '\t')) wsEnd++;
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
		return sepEnd;
	});

	parts.push({
		content: text.slice(rowStart),
		separator: ''
	});

	return parts;
}

/**
 * Returns true if the expression contains an unescaped `&` outside nested
 * environments and braced groups.
 */
export function hasTopLevelAmpersand(latex: string): boolean {
	return scanTopLevel(latex, (i) => (latex[i] === '&' ? 'stop' : undefined));
}

/**
 * Inserts an alignment tab `&` before the first top-level relation operator
 * when the expression does not already contain a top-level unescaped `&`.
 */
export function insertAlignmentMarker(rawLatex: string): string {
	const latex = rawLatex.trim();
	if (!latex || hasTopLevelAmpersand(latex)) return latex;

	let anchorIndex = -1;
	scanTopLevel(latex, (i) => {
		if (isRelationAt(latex, i)) {
			anchorIndex = i;
			return 'stop';
		}
	});

	if (anchorIndex === -1) return latex;
	const before = latex.slice(0, anchorIndex).trimEnd();
	const after = latex.slice(anchorIndex);
	return before ? `${before} &${after}` : `&${after}`;
}
