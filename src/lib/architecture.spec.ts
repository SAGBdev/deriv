import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const SRC_DIR = path.join(REPO_ROOT, 'src');
const SRC_LIB_DIR = path.join(SRC_DIR, 'lib');

const SOURCE_EXTENSIONS = new Set(['.ts', '.js', '.svelte']);
const RESOLVE_EXTENSIONS = ['.ts', '.js', '.svelte', '/index.ts', '/index.js'];

function isSpecOrDeclaration(filePath: string): boolean {
	return (
		filePath.endsWith('.spec.ts') ||
		filePath.endsWith('.svelte.spec.ts') ||
		filePath.endsWith('.test.ts') ||
		filePath.endsWith('.d.ts')
	);
}

function collectSourceFiles(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir)) {
		const fullPath = path.join(dir, entry);
		const stat = statSync(fullPath);
		if (stat.isDirectory()) {
			files.push(...collectSourceFiles(fullPath));
		} else if (SOURCE_EXTENSIONS.has(path.extname(fullPath)) && !isSpecOrDeclaration(fullPath)) {
			files.push(fullPath);
		}
	}
	return files.sort();
}

function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function isTypeOnlyNamedClause(clause: string): boolean {
	const match = clause.trim().match(/^\{([\s\S]*)\}$/);
	if (!match) return false;
	const entries = match[1]
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean);
	return entries.length > 0 && entries.every((entry) => /^type\s+/.test(entry));
}

function extractRuntimeImports(source: string): string[] {
	const cleaned = stripComments(source);
	const specifiers: string[] = [];
	const importExportRegex =
		/^\s*(?:import|export)\s+(type\s+)?(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]/gm;

	for (const match of cleaned.matchAll(importExportRegex)) {
		const isTypeKeyword = Boolean(match[1]);
		const clause = match[2] ?? '';
		const specifier = match[3];
		if (!specifier) continue;
		if (isTypeKeyword) continue;
		if (clause && isTypeOnlyNamedClause(clause)) continue;
		specifiers.push(specifier);
	}

	return specifiers;
}

function resolveExistingFile(candidate: string): string | null {
	try {
		if (statSync(candidate).isFile()) return candidate;
	} catch {
		// Try extension candidates below
	}
	for (const ext of RESOLVE_EXTENSIONS) {
		const withExt = `${candidate}${ext}`;
		try {
			if (statSync(withExt).isFile()) return withExt;
		} catch {
			// Continue trying candidates
		}
	}
	return null;
}

function resolveInternalImport(fromFile: string, specifier: string): string | null {
	let candidate: string | null = null;
	if (specifier.startsWith('#lib/') || specifier.startsWith('$lib/')) {
		candidate = path.join(SRC_LIB_DIR, specifier.slice(5));
	} else if (specifier.startsWith('.')) {
		candidate = path.resolve(path.dirname(fromFile), specifier);
	}
	if (!candidate) return null;
	const resolved = resolveExistingFile(candidate);
	if (!resolved || !resolved.startsWith(SRC_LIB_DIR + path.sep)) return null;
	return resolved;
}

function findImportCycles(graph: Map<string, string[]>): string[][] {
	const state = new Map<string, 0 | 1 | 2>();
	const stack: string[] = [];
	const cycles: string[][] = [];

	const nodes = [...graph.keys()].sort();

	function visit(node: string): void {
		state.set(node, 1);
		stack.push(node);

		const neighbors = [...(graph.get(node) ?? [])].sort();
		for (const next of neighbors) {
			const nextState = state.get(next) ?? 0;
			if (nextState === 1) {
				const cycleStart = stack.indexOf(next);
				if (cycleStart >= 0) {
					cycles.push([...stack.slice(cycleStart), next]);
				}
			} else if (nextState === 0) {
				visit(next);
			}
		}

		stack.pop();
		state.set(node, 2);
	}

	for (const node of nodes) {
		if ((state.get(node) ?? 0) === 0) {
			visit(node);
		}
	}

	return cycles;
}

function buildLibRuntimeImportGraph(): Map<string, string[]> {
	const files = collectSourceFiles(SRC_LIB_DIR);
	const graph = new Map<string, string[]>();

	for (const file of files) {
		const source = readFileSync(file, 'utf8');
		const targets = new Set<string>();
		for (const specifier of extractRuntimeImports(source)) {
			const resolved = resolveInternalImport(file, specifier);
			if (resolved) {
				targets.add(path.relative(REPO_ROOT, resolved));
			}
		}
		graph.set(path.relative(REPO_ROOT, file), [...targets]);
	}

	return graph;
}

describe('architecture boundaries', () => {
	it('detects synthetic import cycles and accepts acyclic graphs', () => {
		const cyclicGraph = new Map<string, string[]>([
			['a.ts', ['b.ts']],
			['b.ts', ['a.ts']]
		]);
		const cycles = findImportCycles(cyclicGraph);
		expect(cycles).toEqual([['a.ts', 'b.ts', 'a.ts']]);

		const acyclicGraph = new Map<string, string[]>([
			['a.ts', ['b.ts']],
			['b.ts', []]
		]);
		expect(findImportCycles(acyclicGraph)).toEqual([]);
	});

	// Scans non-spec production files (.ts, .js, .svelte) in src/lib/ for static non-type import/export cycles.
	it('has zero runtime import cycles across src/lib/', () => {
		const graph = buildLibRuntimeImportGraph();
		expect(graph.size).toBeGreaterThan(0);

		const cycles = findImportCycles(graph);
		expect(
			cycles,
			`Found runtime import cycles: ${cycles.map((c) => c.join(' -> ')).join('; ')}`
		).toEqual([]);
	});
});

describe('KaTeX bundle isolation', () => {
	const katexHelperRelPath = 'src/lib/latex/katex.ts';
	const staticKatexImport = /^\s*import\s+(?!type\b)[^'"]*from\s+['"]katex['"]/m;
	const sideEffectKatexImport = /^\s*import\s+['"]katex['"]/m;
	const eagerCssImport = /^\s*import\s+['"]katex\/dist\/katex\.min\.css['"]/m;

	it('does not statically import katex runtime anywhere in src/', () => {
		const files = collectSourceFiles(SRC_DIR);
		expect(files.length).toBeGreaterThan(0);

		for (const file of files) {
			const relPath = path.relative(REPO_ROOT, file);
			const source = stripComments(readFileSync(file, 'utf8'));
			expect(source, `${relPath} must not statically import katex`).not.toMatch(staticKatexImport);
			expect(source, `${relPath} must not side-effect import katex`).not.toMatch(
				sideEffectKatexImport
			);
		}
	});

	it('does not eagerly import katex.min.css outside src/lib/latex/katex.ts', () => {
		const files = collectSourceFiles(SRC_DIR);
		expect(files.length).toBeGreaterThan(0);

		for (const file of files) {
			const relPath = path.relative(REPO_ROOT, file);
			if (relPath === katexHelperRelPath) continue;
			const source = stripComments(readFileSync(file, 'utf8'));
			expect(source, `${relPath} must not eagerly import katex.min.css`).not.toMatch(
				eagerCssImport
			);
		}
	});
});

describe('/simple isolation boundaries', () => {
	const simpleDirs = [
		path.join(SRC_DIR, 'routes/simple'),
		path.join(SRC_LIB_DIR, 'simple'),
		path.join(SRC_LIB_DIR, 'components/simple')
	];
	const forbiddenPrefixes = [
		path.join(SRC_LIB_DIR, 'canvas') + path.sep,
		path.join(SRC_LIB_DIR, 'workspace') + path.sep,
		path.join(SRC_LIB_DIR, 'workspace/storage') + path.sep,
		path.join(SRC_LIB_DIR, 'workspace/storage.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-persistence-manager.ts'),
		path.join(SRC_LIB_DIR, 'workspace/persistence-write-queue.ts')
	];

	it('keeps /simple free of Canvas2D and workspace imports', () => {
		const simpleFiles = simpleDirs.flatMap((dir) => collectSourceFiles(dir));
		expect(simpleFiles.length).toBeGreaterThan(0);

		const importRegex =
			/(?:^\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\))/gm;

		for (const file of simpleFiles) {
			const relPath = path.relative(REPO_ROOT, file);
			const source = stripComments(readFileSync(file, 'utf8'));
			for (const match of source.matchAll(importRegex)) {
				const specifier = match[1] ?? match[2];
				if (!specifier) continue;
				const resolved = resolveInternalImport(file, specifier);
				if (!resolved) continue;
				for (const forbidden of forbiddenPrefixes) {
					expect(
						resolved.startsWith(forbidden) || resolved === forbidden,
						`${relPath} must not import ${path.relative(REPO_ROOT, resolved)}`
					).toBe(false);
				}
			}
		}
	});
});

describe('media layer boundaries', () => {
	const mediaDir = path.join(SRC_LIB_DIR, 'media');
	const forbiddenPrefixes = [
		path.join(SRC_LIB_DIR, 'workspace') + path.sep,
		path.join(SRC_LIB_DIR, 'simple') + path.sep,
		path.join(SRC_LIB_DIR, 'ocr') + path.sep
	];

	it('keeps src/lib/media/ free of feature modules and Svelte components', () => {
		const mediaFiles = collectSourceFiles(mediaDir);
		expect(mediaFiles.length).toBeGreaterThan(0);

		const importRegex =
			/(?:^\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\))/gm;

		for (const file of mediaFiles) {
			const relPath = path.relative(REPO_ROOT, file);
			const source = stripComments(readFileSync(file, 'utf8'));
			for (const match of source.matchAll(importRegex)) {
				const specifier = match[1] ?? match[2];
				if (!specifier) continue;
				const resolved = resolveInternalImport(file, specifier);
				if (!resolved) continue;
				expect(resolved.endsWith('.svelte'), `${relPath} must not import Svelte component`).toBe(
					false
				);
				for (const forbidden of forbiddenPrefixes) {
					expect(
						resolved.startsWith(forbidden) || resolved === forbidden,
						`${relPath} must not import ${path.relative(REPO_ROOT, resolved)}`
					).toBe(false);
				}
			}
		}
	});
});

describe('domain toast isolation boundaries', () => {
	const domainDirs = [
		path.join(SRC_LIB_DIR, 'ocr'),
		path.join(SRC_LIB_DIR, 'simple'),
		path.join(SRC_LIB_DIR, 'workspace')
	];
	const toastFile = path.join(SRC_LIB_DIR, 'ui/toast.svelte.ts');

	it('forbids value and type imports of #lib/ui/toast.svelte.ts from ocr, simple, and workspace modules', () => {
		const domainFiles = domainDirs.flatMap((dir) => collectSourceFiles(dir));
		expect(domainFiles.length).toBeGreaterThan(0);

		const importRegex =
			/(?:^\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\))/gm;

		for (const file of domainFiles) {
			const relPath = path.relative(REPO_ROOT, file);
			const source = stripComments(readFileSync(file, 'utf8'));
			for (const match of source.matchAll(importRegex)) {
				const specifier = match[1] ?? match[2];
				if (!specifier) continue;
				const resolved = resolveInternalImport(file, specifier);
				if (!resolved) continue;
				expect(
					resolved === toastFile,
					`${relPath} must not import ${path.relative(REPO_ROOT, toastFile)}`
				).toBe(false);
			}
		}
	});
});

describe('workspace layer boundaries', () => {
	const stateModules = [
		path.join(SRC_LIB_DIR, 'workspace/canvas-ui-state.svelte.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-document-state.svelte.ts')
	];
	const controllerModules = new Set([
		path.join(SRC_LIB_DIR, 'workspace/canvas-controller.svelte.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-camera-controller.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-draft-capture.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-input-state-machine.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-keyboard-router.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-media-ingestion.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-ocr-runner.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-persistence-manager.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-selection-modes.ts'),
		path.join(SRC_LIB_DIR, 'workspace/canvas-viewport-adapter.ts')
	]);

	it('forbids workspace state modules from importing workspace controller modules', () => {
		const importRegex =
			/(?:^\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\))/gm;

		for (const file of stateModules) {
			const relPath = path.relative(REPO_ROOT, file);
			const source = stripComments(readFileSync(file, 'utf8'));
			for (const match of source.matchAll(importRegex)) {
				const specifier = match[1] ?? match[2];
				if (!specifier) continue;
				const resolved = resolveInternalImport(file, specifier);
				if (!resolved) continue;
				expect(
					controllerModules.has(resolved),
					`${relPath} must not import controller module ${path.relative(REPO_ROOT, resolved)}`
				).toBe(false);
			}
		}
	});
});
