import type { TypstDiagnostic } from './typstDiagnostics.ts';
import {
  formatDisplayPath,
  getParentDirectory,
  normalizePathForStorageKey,
} from './typstPathUtils.ts';

export interface TypstRootSuggestion {
  suggestedRoot: string;
  levelsUp: number;
  matchedReason: string;
}

const OUTSIDE_ROOT_PATTERNS: readonly RegExp[] = [
  /cannot read file outside of project root/i,
  /cannot escape project root/i,
  /escapes?\s+(?:the\s+)?project root/i,
  /outside of project root/i,
  /outside project root/i,
  /outside of (?:the\s+)?root/i,
  /\baccess denied\b/i,
];

const PARENT_TRAVERSAL_SEQUENCE_RE = /(?:\.\.[\\/])+/g;

function detectOutsideRootReason(text: string): string | null {
  for (const pattern of OUTSIDE_ROOT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return match[0];
    }
  }
  return null;
}

function detectMaxParentTraversalDepth(text: string): number {
  let maxDepth = 0;
  const matches = text.match(PARENT_TRAVERSAL_SEQUENCE_RE);
  if (!matches) return 0;
  for (const seq of matches) {
    const depth = (seq.match(/\.\.[\\/]/g) ?? []).length;
    if (depth > maxDepth) {
      maxDepth = depth;
    }
  }
  return maxDepth;
}

function isAncestorOrSameDirectory(candidateDir: string, targetDir: string): boolean {
  const candidateKey = normalizePathForStorageKey(candidateDir);
  const targetKey = normalizePathForStorageKey(targetDir);
  if (!candidateKey || !targetKey) return false;
  if (candidateKey === targetKey) return true;
  if (candidateKey.endsWith('/') || candidateKey.endsWith('\\')) {
    return targetKey.startsWith(candidateKey);
  }
  return (
    targetKey.startsWith(`${candidateKey}/`) ||
    targetKey.startsWith(`${candidateKey}\\`)
  );
}

function climbParentDirectory(startDir: string, steps: number): { dir: string | null; climbed: number } {
  let current = startDir;
  let climbed = 0;
  for (let i = 0; i < steps; i += 1) {
    const parent = getParentDirectory(current);
    if (!parent) {
      return { dir: climbed > 0 ? current : null, climbed };
    }
    current = parent;
    climbed += 1;
  }
  return { dir: current, climbed };
}

function computeLevelsUp(fromDir: string, toDir: string): number {
  const targetKey = normalizePathForStorageKey(toDir);
  let current: string | null = fromDir;
  let steps = 0;
  while (current && steps < 64) {
    if (normalizePathForStorageKey(current) === targetKey) {
      return Math.max(1, steps);
    }
    current = getParentDirectory(current);
    steps += 1;
  }
  return 1;
}

/**
 * Inspects Typst compiler diagnostics and raw stderr for parent-directory / outside-project-root
 * access errors and computes a candidate ancestor directory to suggest for `--root`.
 *
 * Returns `null` for unrelated syntax/missing-file errors or when no higher ancestor exists.
 */
export function suggestTypstRootForDiagnostics(
  diagnostics: readonly TypstDiagnostic[],
  rawStderr: string,
  watchedPath: string | null,
  currentRootDir: string,
): TypstRootSuggestion | null {
  if (!watchedPath || !watchedPath.trim()) {
    return null;
  }

  const combinedText = [
    ...diagnostics.flatMap((d) => [d.message, d.raw]),
    rawStderr,
  ]
    .filter((part) => typeof part === 'string' && part.length > 0)
    .join('\n');

  if (!combinedText.trim()) {
    return null;
  }

  const matchedReason = detectOutsideRootReason(combinedText);
  if (!matchedReason) {
    return null;
  }

  const watchedDir = getParentDirectory(watchedPath);
  if (!watchedDir) {
    return null;
  }

  const trimmedCurrentRoot = formatDisplayPath(currentRootDir).trim();
  const currentRootKey = trimmedCurrentRoot ? normalizePathForStorageKey(trimmedCurrentRoot) : '';
  const maxTraversalDepth = detectMaxParentTraversalDepth(combinedText);

  let candidate: string | null = null;
  if (maxTraversalDepth > 0) {
    candidate = climbParentDirectory(watchedDir, maxTraversalDepth).dir;
  } else if (trimmedCurrentRoot && isAncestorOrSameDirectory(trimmedCurrentRoot, watchedDir)) {
    candidate = getParentDirectory(trimmedCurrentRoot);
  } else {
    candidate = getParentDirectory(watchedDir);
  }

  if (!candidate) {
    return null;
  }

  // If the computed candidate equals the already-configured --root, climb one more level.
  if (currentRootKey && normalizePathForStorageKey(candidate) === currentRootKey) {
    candidate = getParentDirectory(candidate);
    if (!candidate) {
      return null;
    }
  }

  const formattedCandidate = formatDisplayPath(candidate);
  return {
    suggestedRoot: formattedCandidate,
    levelsUp: computeLevelsUp(watchedDir, formattedCandidate),
    matchedReason,
  };
}
