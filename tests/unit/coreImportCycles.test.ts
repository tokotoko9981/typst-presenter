// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CORE_ROOT = path.resolve(fileURLToPath(new URL('../../src/core', import.meta.url)));

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
}

function resolveCoreTarget(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) {
    return null;
  }
  const rawTarget = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [
    rawTarget,
    `${rawTarget}.ts`,
    `${rawTarget}.tsx`,
    path.join(rawTarget, 'index.ts'),
    path.join(rawTarget, 'index.tsx'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const rel = path.relative(CORE_ROOT, candidate);
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
        return rel.replace(/\\/g, '/');
      }
      return null;
    }
  }
  return null;
}

function stripCommentsAndStringsForImportScan(source: string): string {
  // Replace block comments and line comments with spaces while keeping string literals intact.
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
}

function extractImportSpecifiers(rawSource: string): string[] {
  const source = stripCommentsAndStringsForImportScan(rawSource);
  const specifiers = new Set<string>();

  const staticFromRe =
    /(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  for (const match of source.matchAll(staticFromRe)) {
    const specifier = match[1];
    if (specifier) {
      specifiers.add(specifier);
    }
  }

  const dynamicImportRe =
    /(?<![.\w$])import\s*\(\s*(?:['"]([^'"]+)['"]|`([^`$]+)`)\s*(?:,|\))/g;

  for (const match of source.matchAll(dynamicImportRe)) {
    const specifier = match[1] ?? match[2];
    if (specifier) {
      specifiers.add(specifier);
    }
  }

  return Array.from(specifiers);
}

function extractCoreImports(filePath: string): string[] {
  const rawSource = fs.readFileSync(filePath, 'utf8');
  const deps = new Set<string>();

  for (const specifier of extractImportSpecifiers(rawSource)) {
    const resolved = resolveCoreTarget(filePath, specifier);
    if (resolved) {
      deps.add(resolved);
    }
  }

  return Array.from(deps).sort();
}

function buildCoreDependencyGraph(): Map<string, string[]> {
  const files = collectTsFiles(CORE_ROOT);
  const graph = new Map<string, string[]>();
  for (const file of files) {
    const rel = path.relative(CORE_ROOT, file).replace(/\\/g, '/');
    graph.set(rel, extractCoreImports(file));
  }
  return graph;
}

function findCycles(graph: Map<string, string[]>): string[][] {
  const state = new Map<string, 0 | 1 | 2>(); // 0 = unvisited, 1 = visiting, 2 = visited
  const stack: string[] = [];
  const cycles: string[][] = [];

  const dfs = (node: string) => {
    state.set(node, 1);
    stack.push(node);

    for (const dep of graph.get(node) ?? []) {
      const depState = state.get(dep) ?? 0;
      if (depState === 0) {
        dfs(dep);
      } else if (depState === 1) {
        const startIdx = stack.indexOf(dep);
        cycles.push([...stack.slice(startIdx), dep]);
      }
    }

    stack.pop();
    state.set(node, 2);
  };

  for (const node of Array.from(graph.keys()).sort()) {
    if ((state.get(node) ?? 0) === 0) {
      dfs(node);
    }
  }

  return cycles;
}

describe('src/core import graph (static and dynamic)', () => {
  it('has zero circular dependencies across src/core modules', () => {
    const graph = buildCoreDependencyGraph();
    expect(graph.size).toBeGreaterThan(0);

    const cycles = findCycles(graph);
    expect(cycles).toEqual([]);
  });

  it('keeps src/core/notes/types.ts free of outgoing dependencies', () => {
    const graph = buildCoreDependencyGraph();
    expect(graph.get('notes/types.ts')).toEqual([]);
  });

  it('extracts static and dynamic import specifiers and detects dynamic-import cycles', () => {
    const sample = [
      "import { a } from './alpha';",
      "export { b } from './beta';",
      "const lazy = await import('./gamma');",
      'const withOpts = import("./delta", { with: { type: "json" } });',
      '// import("./ignored-comment");',
      "obj.import('./ignored-method');",
    ].join('\n');

    expect(extractImportSpecifiers(sample).sort()).toEqual([
      './alpha',
      './beta',
      './delta',
      './gamma',
    ]);

    const dynamicCycleGraph = new Map<string, string[]>([
      ['a.ts', extractImportSpecifiers("import { b } from './b';").map((s) => `${s.slice(2)}.ts`)],
      ['b.ts', extractImportSpecifiers("const loadA = () => import('./a');").map((s) => `${s.slice(2)}.ts`)],
    ]);
    expect(findCycles(dynamicCycleGraph)).toEqual([['a.ts', 'b.ts', 'a.ts']]);
  });
});
