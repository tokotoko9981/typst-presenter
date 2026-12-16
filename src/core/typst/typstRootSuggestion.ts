import type { TypstDiagnostic } from './typstDiagnostics.ts';
import {
  formatDisplayPath,
  getParentDirectory,
  isAncestorOrSameDirectory,
  normalizePathForStorageKey,
} from './typstPathUtils.ts';

export interface TypstRootSuggestion {
  suggestedRoot: string;
  levelsUp: number;
  matchedReason: string;
}

export const MAX_SUGGESTED_ROOT_LEVELS_UP = 4;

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

/**
 * Rejects overly broad directories that must never be auto-suggested as `--root`:
 * - filesystem roots (`/`, `C:\`, `C:/`, etc.)
 * - home directories (`/home/<user>`, `/Users/<user>`, `/root`, `C:\Users\<user>`)
 *   and their parent roots (`/home`, `/Users`, `C:\Users`).
 */
export function isDisallowedTypstRootCandidate(dir: string): boolean {
  const formatted = formatDisplayPath(dir).trim();
  if (!formatted) return true;

  // Filesystem root (no parent directory above it)
  if (getParentDirectory(formatted) === null) {
    return true;
  }

  const normalized = formatted.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized || normalized === '/' || /^[a-zA-Z]:$/.test(normalized)) {
    return true;
  }

  // POSIX home roots: /root, /home, /home/<user>, /Users, /Users/<user>
  if (/^\/root$/i.test(normalized)) return true;
  if (/^\/(?:home|users)(?:\/[^/]+)?$/i.test(normalized)) return true;

  // Windows home roots: C:/Users, C:/Users/<user>
  if (/^[a-zA-Z]:\/users(?:\/[^/]+)?$/i.test(normalized)) return true;

  return false;
}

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
 * Returns `null` for unrelated syntax/missing-file errors, when no higher ancestor exists,
 * when the candidate exceeds `MAX_SUGGESTED_ROOT_LEVELS_UP`, or when it resolves to a
 * filesystem root or user home directory.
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
  if (maxTraversalDepth > MAX_SUGGESTED_ROOT_LEVELS_UP) {
    return null;
  }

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

  // If the computed candidate is the same as or narrower (deeper) than the already-configured
  // --root, climb one level above the configured --root instead.
  if (currentRootKey && isAncestorOrSameDirectory(trimmedCurrentRoot, candidate)) {
    candidate = getParentDirectory(trimmedCurrentRoot);
    if (!candidate) {
      return null;
    }
  }

  const formattedCandidate = formatDisplayPath(candidate);
  const levelsUp = computeLevelsUp(watchedDir, formattedCandidate);
  if (levelsUp > MAX_SUGGESTED_ROOT_LEVELS_UP || isDisallowedTypstRootCandidate(formattedCandidate)) {
    return null;
  }

  return {
    suggestedRoot: formattedCandidate,
    levelsUp,
    matchedReason,
  };
}
