import type { Rect } from '#lib/canvas/types.ts';
import type { CaptureGroup, CaptureLink, ChainFormat } from './types.ts';

export interface CaptureChain {
	id: string;
	orderedIds: string[];
	links: CaptureLink[];
	nodeIndexById: ReadonlyMap<string, number>;
	bounds: Rect;
	terminalId: string;
}

export interface ChainNodeInput {
	latex: string;
	comment?: string;
}

export interface Point2D {
	x: number;
	y: number;
}

export interface LinkCurveGeometry {
	start: Point2D;
	control: Point2D;
	end: Point2D;
}

export function hasDirectLink(
	links: readonly CaptureLink[],
	fromId: string,
	toId: string
): boolean {
	return links.some((link) => link.fromId === fromId && link.toId === toId);
}

/**
 * Returns true if adding a directed edge `fromId -> toId` would form a cycle
 * (including a self-loop).
 */
export function wouldCreateCycle(
	links: readonly CaptureLink[],
	fromId: string,
	toId: string
): boolean {
	if (fromId === toId) return true;

	const adjacency = new Map<string, string[]>();
	for (const link of links) {
		const next = adjacency.get(link.fromId);
		if (next) {
			next.push(link.toId);
		} else {
			adjacency.set(link.fromId, [link.toId]);
		}
	}

	const visited = new Set<string>([toId]);
	const stack = [toId];
	while (stack.length > 0) {
		const current = stack.pop()!;
		if (current === fromId) return true;
		const neighbors = adjacency.get(current);
		if (!neighbors) continue;
		for (const neighbor of neighbors) {
			if (!visited.has(neighbor)) {
				visited.add(neighbor);
				stack.push(neighbor);
			}
		}
	}
	return false;
}

function compareCapturesSpatially(a: CaptureGroup, b: CaptureGroup): number {
	const dy = a.rect.y - b.rect.y;
	if (Math.abs(dy) > 12) return dy;
	const dx = a.rect.x - b.rect.x;
	if (Math.abs(dx) > 1) return dx;
	return a.id.localeCompare(b.id);
}

/**
 * Computes all connected capture chains (components with at least 2 linked captures),
 * ordering each chain topologically with spatial tie-breaking.
 */
export function computeCaptureChains(
	captures: readonly CaptureGroup[],
	links: readonly CaptureLink[]
): CaptureChain[] {
	const byId = new Map<string, CaptureGroup>();
	for (const group of captures) {
		byId.set(group.id, group);
	}

	const validLinks = links.filter(
		(link) => link.fromId !== link.toId && byId.has(link.fromId) && byId.has(link.toId)
	);
	if (validLinks.length === 0) return [];

	const undirected = new Map<string, Set<string>>();
	const ensureNode = (id: string) => {
		let set = undirected.get(id);
		if (!set) {
			set = new Set<string>();
			undirected.set(id, set);
		}
		return set;
	};

	for (const link of validLinks) {
		ensureNode(link.fromId).add(link.toId);
		ensureNode(link.toId).add(link.fromId);
	}

	const visited = new Set<string>();
	const chains: CaptureChain[] = [];

	for (const startId of undirected.keys()) {
		if (visited.has(startId)) continue;

		const componentIds: string[] = [];
		const queue = [startId];
		visited.add(startId);
		while (queue.length > 0) {
			const current = queue.shift()!;
			componentIds.push(current);
			for (const neighbor of undirected.get(current) ?? []) {
				if (!visited.has(neighbor)) {
					visited.add(neighbor);
					queue.push(neighbor);
				}
			}
		}

		if (componentIds.length < 2) continue;

		const componentSet = new Set(componentIds);
		const componentLinks = validLinks.filter(
			(link) => componentSet.has(link.fromId) && componentSet.has(link.toId)
		);

		const inDegree = new Map<string, number>();
		const outgoing = new Map<string, string[]>();
		for (const id of componentIds) {
			inDegree.set(id, 0);
			outgoing.set(id, []);
		}
		for (const link of componentLinks) {
			inDegree.set(link.toId, (inDegree.get(link.toId) ?? 0) + 1);
			outgoing.get(link.fromId)!.push(link.toId);
		}

		const ready = componentIds
			.filter((id) => (inDegree.get(id) ?? 0) === 0)
			.sort((a, b) => compareCapturesSpatially(byId.get(a)!, byId.get(b)!));

		const orderedIds: string[] = [];
		while (ready.length > 0) {
			const current = ready.shift()!;
			orderedIds.push(current);
			for (const nextId of outgoing.get(current) ?? []) {
				const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
				inDegree.set(nextId, nextDeg);
				if (nextDeg === 0) {
					ready.push(nextId);
					ready.sort((a, b) => compareCapturesSpatially(byId.get(a)!, byId.get(b)!));
				}
			}
		}

		// Graceful fallback if corrupted persisted data contained a cycle
		if (orderedIds.length < componentIds.length) {
			const placed = new Set(orderedIds);
			const remaining = componentIds
				.filter((id) => !placed.has(id))
				.sort((a, b) => compareCapturesSpatially(byId.get(a)!, byId.get(b)!));
			orderedIds.push(...remaining);
		}

		const nodeIndexById = new Map<string, number>();
		let minX = Infinity;
		let minY = Infinity;
		let maxX = -Infinity;
		let maxY = -Infinity;

		for (let i = 0; i < orderedIds.length; i++) {
			const id = orderedIds[i];
			nodeIndexById.set(id, i + 1);
			const rect = byId.get(id)!.rect;
			minX = Math.min(minX, rect.x);
			minY = Math.min(minY, rect.y);
			maxX = Math.max(maxX, rect.x + rect.width);
			maxY = Math.max(maxY, rect.y + rect.height);
		}

		chains.push({
			id: orderedIds[0],
			orderedIds,
			links: componentLinks,
			nodeIndexById,
			bounds: {
				x: minX,
				y: minY,
				width: Math.max(0, maxX - minX),
				height: Math.max(0, maxY - minY)
			},
			terminalId: orderedIds[orderedIds.length - 1]
		});
	}

	chains.sort((a, b) => {
		const dy = a.bounds.y - b.bounds.y;
		if (Math.abs(dy) > 12) return dy;
		return a.bounds.x - b.bounds.x;
	});

	return chains;
}

const ALIGN_COMMANDS = [
	'\\implies',
	'\\iff',
	'\\rightarrow',
	'\\longrightarrow',
	'\\approx',
	'\\equiv',
	'\\leq',
	'\\geq',
	'\\neq',
	'\\le',
	'\\ge',
	'\\ne',
	'\\to'
];

function isAlpha(ch: string): boolean {
	return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

/**
 * Inserts an alignment tab `&` before the first top-level relation operator
 * so multi-line derivations align cleanly in `\begin{aligned}`.
 */
export function insertAlignmentMarker(rawLatex: string): string {
	const latex = rawLatex.trim();
	if (!latex) return '';

	let braceDepth = 0;
	let envDepth = 0;

	// First check if the expression already contains an unescaped `&` at top level
	for (let i = 0; i < latex.length; i++) {
		const ch = latex[i];
		if (ch === '\\') {
			i++;
			continue;
		}
		if (ch === '&') {
			return latex;
		}
	}

	for (let i = 0; i < latex.length; i++) {
		const ch = latex[i];
		if (ch === '{') {
			braceDepth++;
			continue;
		}
		if (ch === '}') {
			braceDepth = Math.max(0, braceDepth - 1);
			continue;
		}
		if (ch === '\\') {
			if (latex.startsWith('\\begin{', i)) {
				envDepth++;
				i += 6;
				continue;
			}
			if (latex.startsWith('\\end{', i)) {
				envDepth = Math.max(0, envDepth - 1);
				i += 4;
				continue;
			}
			if (braceDepth === 0 && envDepth === 0) {
				for (const cmd of ALIGN_COMMANDS) {
					if (latex.startsWith(cmd, i)) {
						const after = latex[i + cmd.length];
						if (!after || !isAlpha(after)) {
							return `${latex.slice(0, i)}&${latex.slice(i)}`;
						}
					}
				}
			}
			// Skip control sequence name
			let j = i + 1;
			while (j < latex.length && isAlpha(latex[j])) j++;
			i = j > i + 1 ? j - 1 : i + 1;
			continue;
		}
		if (braceDepth === 0 && envDepth === 0 && (ch === '=' || ch === '<' || ch === '>')) {
			return `${latex.slice(0, i)}&${latex.slice(i)}`;
		}
	}

	return latex;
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

/**
 * Clips a ray from the center of `rect` toward `target` onto `rect`'s perimeter
 * with optional outward padding.
 */
export function clipRayToRectEdge(rect: Rect, target: Point2D, padding = 4): Point2D {
	const cx = rect.x + rect.width / 2;
	const cy = rect.y + rect.height / 2;
	const dx = target.x - cx;
	const dy = target.y - cy;

	if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
		return { x: cx, y: cy };
	}

	const hw = rect.width / 2 + padding;
	const hh = rect.height / 2 + padding;

	const tx = Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Infinity;
	const ty = Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Infinity;
	const t = Math.min(tx, ty);

	return {
		x: cx + dx * t,
		y: cy + dy * t
	};
}

/**
 * Computes a gently curved quadratic Bézier arrow between two capture rects.
 */
export function computeLinkCurve(fromRect: Rect, toRect: Rect, edgePadding = 5): LinkCurveGeometry {
	const fromCenter: Point2D = {
		x: fromRect.x + fromRect.width / 2,
		y: fromRect.y + fromRect.height / 2
	};
	const toCenter: Point2D = {
		x: toRect.x + toRect.width / 2,
		y: toRect.y + toRect.height / 2
	};

	const start = clipRayToRectEdge(fromRect, toCenter, edgePadding);
	const end = clipRayToRectEdge(toRect, fromCenter, edgePadding);

	const dx = end.x - start.x;
	const dy = end.y - start.y;
	const dist = Math.hypot(dx, dy);
	const midX = (start.x + end.x) / 2;
	const midY = (start.y + end.y) / 2;

	if (dist < 1) {
		return { start, control: { x: midX, y: midY }, end };
	}

	// Subtle perpendicular bend so arrows read cleanly and avoid straight-line overlap
	const bend = Math.min(28, dist * 0.14);
	const nx = -dy / dist;
	const ny = dx / dist;

	return {
		start,
		control: {
			x: midX + nx * bend,
			y: midY + ny * bend
		},
		end
	};
}

function distanceToSegment(px: number, py: number, a: Point2D, b: Point2D): number {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const lenSq = dx * dx + dy * dy;
	if (lenSq < 1e-9) return Math.hypot(px - a.x, py - a.y);
	const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq));
	return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

export function evalQuadraticBezier(curve: LinkCurveGeometry, t: number): Point2D {
	const mt = 1 - t;
	return {
		x: mt * mt * curve.start.x + 2 * mt * t * curve.control.x + t * t * curve.end.x,
		y: mt * mt * curve.start.y + 2 * mt * t * curve.control.y + t * t * curve.end.y
	};
}

export function isPointWithinCurveBounds(
	px: number,
	py: number,
	curve: LinkCurveGeometry,
	margin: number
): boolean {
	const minX = Math.min(curve.start.x, curve.control.x, curve.end.x) - margin;
	const maxX = Math.max(curve.start.x, curve.control.x, curve.end.x) + margin;
	if (px < minX || px > maxX) return false;
	const minY = Math.min(curve.start.y, curve.control.y, curve.end.y) - margin;
	const maxY = Math.max(curve.start.y, curve.control.y, curve.end.y) + margin;
	return py >= minY && py <= maxY;
}

export function distanceToLinkCurve(px: number, py: number, curve: LinkCurveGeometry): number {
	const steps = 16;
	let minDist = Infinity;
	let prev = curve.start;
	for (let i = 1; i <= steps; i++) {
		const next = evalQuadraticBezier(curve, i / steps);
		const d = distanceToSegment(px, py, prev, next);
		if (d < minDist) minDist = d;
		prev = next;
	}
	return minDist;
}
