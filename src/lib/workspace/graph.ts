import type { Rect } from '#lib/canvas/types.ts';
import type { CaptureGroup, CaptureLink } from './types.ts';

export interface CaptureChain {
	id: string;
	orderedIds: string[];
	links: CaptureLink[];
	nodeIndexById: ReadonlyMap<string, number>;
	bounds: Rect;
	terminalId: string;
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
