import { insertAlignmentMarker } from '#lib/latex/alignment.ts';
import type { ChainFormat } from './types.ts';

export interface ChainNodeInput {
	latex: string;
	comment?: string;
}

/**
 * Escapes user comment text for safe inclusion inside LaTeX `\text{...}`.
 */
export function escapeLatexText(comment: string): string {
	return comment
		.trim()
		.replace(/\\/g, '\\textbackslash{}')
		.replace(/([{}%$#&_])/g, '\\$1')
		.replace(/\^/g, '\\^{}')
		.replace(/~/g, '\\~{}');
}

/**
 * Composes a multi-line KaTeX-renderable LaTeX block for a chain of captures.
 */
export function composeChainLatex(
	nodes: readonly ChainNodeInput[],
	format: 'aligned' | 'gather'
): string {
	const lines: string[] = [];

	for (const node of nodes) {
		const expr = node.latex.trim();
		const comment = (node.comment ?? '').trim();
		if (!expr && !comment) continue;

		if (format === 'aligned') {
			const alignedExpr = expr ? insertAlignmentMarker(expr) : '';
			const escapedComment = comment ? `&& \\quad \\text{(${escapeLatexText(comment)})}` : '';
			if (alignedExpr && escapedComment) {
				lines.push(`${alignedExpr} ${escapedComment}`);
			} else if (alignedExpr) {
				lines.push(alignedExpr);
			} else {
				lines.push(`&\\text{${escapeLatexText(comment)}}`);
			}
		} else {
			const escapedComment = comment ? `\\quad \\text{(${escapeLatexText(comment)})}` : '';
			if (expr && escapedComment) {
				lines.push(`${expr} ${escapedComment}`);
			} else if (expr) {
				lines.push(expr);
			} else {
				lines.push(`\\text{${escapeLatexText(comment)}}`);
			}
		}
	}

	if (lines.length === 0) return '';
	const env = format === 'aligned' ? 'aligned' : 'gather';
	return `\\begin{${env}}\n${lines.join(' \\\\\n')}\n\\end{${env}}`;
}

/**
 * Composes copy-ready output for a chain in the requested format.
 */
export function composeChainOutput(nodes: readonly ChainNodeInput[], format: ChainFormat): string {
	if (format === 'markdown') {
		const sections: string[] = [];
		for (const node of nodes) {
			const expr = node.latex.trim();
			const comment = (node.comment ?? '').trim();
			if (!expr && !comment) continue;
			if (comment && expr) {
				sections.push(`<!-- ${comment} -->\n${comment}\n\n$$\n${expr}\n$$`);
			} else if (expr) {
				sections.push(`$$\n${expr}\n$$`);
			} else {
				sections.push(comment);
			}
		}
		return sections.join('\n\n');
	}

	const body = composeChainLatex(nodes, format);
	if (!body) return '';
	return `$$\n${body}\n$$`;
}
