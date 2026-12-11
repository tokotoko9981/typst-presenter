const WIN_EXTENDED_UNC_PREFIX_RE = /^\\\\\?\\UNC\\/i;
const WIN_EXTENDED_PREFIX_RE = /^\\\\\?\\/;
const WIN_DRIVE_PATH_RE = /^[a-zA-Z]:([\\/]|$)/;
const WIN_UNC_PATH_RE = /^\\\\/;

function stripWindowsExtendedPrefix(path: string): string {
  if (WIN_EXTENDED_UNC_PREFIX_RE.test(path)) {
    return `\\\\${path.replace(WIN_EXTENDED_UNC_PREFIX_RE, '')}`;
  }
  if (WIN_EXTENDED_PREFIX_RE.test(path)) {
    return path.replace(WIN_EXTENDED_PREFIX_RE, '');
  }
  return path;
}

/**
 * Strips matching outer quotes (e.g. from Windows "Copy as path") and Windows extended-length
 * path prefixes (`\\?\` and `\\?\UNC\`, including when preceded by leading whitespace) for
 * clean UI display, while preserving normal in-progress typing (such as trailing spaces).
 */
export function formatDisplayPath(rawPath: string): string {
  if (!rawPath) return rawPath;
  const trimmed = rawPath.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    const unwrapped = trimmed.slice(1, -1).trim();
    return stripWindowsExtendedPrefix(unwrapped);
  }
  if (WIN_EXTENDED_UNC_PREFIX_RE.test(trimmed) || WIN_EXTENDED_PREFIX_RE.test(trimmed)) {
    return stripWindowsExtendedPrefix(trimmed);
  }
  return rawPath;
}

/**
 * Produces a stable storage key for a file or directory path.
 * - Windows drive paths (`C:\...`, `C:/...`, `\\?\C:\...`) and UNC paths (`\\server\share\...`)
 *   are canonicalized to backslashes, deduplicated, trimmed of trailing slashes (except roots),
 *   and lowercased so case/separator differences do not create duplicate entries.
 * - POSIX paths preserve case sensitivity while normalizing repeated/trailing slashes.
 */
export function normalizePathForStorageKey(rawPath: string): string {
  const cleaned = formatDisplayPath(rawPath).trim();
  if (!cleaned) return '';

  if (WIN_UNC_PATH_RE.test(cleaned)) {
    const body = cleaned
      .slice(2)
      .replace(/\//g, '\\')
      .replace(/\\{2,}/g, '\\')
      .replace(/\\+$/, '');
    return body ? `\\\\${body}`.toLowerCase() : '';
  }

  if (WIN_DRIVE_PATH_RE.test(cleaned)) {
    const drive = cleaned.slice(0, 2).toLowerCase();
    const rest = cleaned
      .slice(2)
      .replace(/\//g, '\\')
      .replace(/\\{2,}/g, '\\');
    if (!rest || rest === '\\') {
      return `${drive}\\`;
    }
    const trimmedRest = rest.replace(/\\+$/, '');
    if (!trimmedRest) {
      return `${drive}\\`;
    }
    return `${drive}${trimmedRest.startsWith('\\') ? trimmedRest : `\\${trimmedRest}`}`.toLowerCase();
  }

  if (cleaned.startsWith('/')) {
    const collapsed = cleaned.replace(/\/{2,}/g, '/');
    const trimmed = collapsed.replace(/\/+$/, '');
    return trimmed || '/';
  }

  return cleaned.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
}

/**
 * Returns true if `candidateDir` is the same directory as or an ancestor directory of `targetDir`.
 */
export function isAncestorOrSameDirectory(candidateDir: string, targetDir: string): boolean {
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

/**
 * Returns the parent directory of a Windows, UNC, or POSIX path, or `null` when
 * the path is empty or already at its filesystem root.
 */
export function getParentDirectory(rawPath: string): string | null {
  const cleaned = formatDisplayPath(rawPath).trim();
  if (!cleaned) return null;

  if (WIN_UNC_PATH_RE.test(cleaned)) {
    const trimmed = cleaned.replace(/[\\/]+$/, '');
    const parts = trimmed
      .slice(2)
      .split(/[\\/]+/)
      .filter((segment) => segment.length > 0);
    // `\\server` or `\\server\share` is already the UNC share root.
    if (parts.length <= 2) {
      return null;
    }
    return `\\\\${parts.slice(0, -1).join('\\')}`;
  }

  if (WIN_DRIVE_PATH_RE.test(cleaned)) {
    const drive = cleaned.slice(0, 2);
    const rest = cleaned.slice(2);
    const sep = rest.includes('\\') || !rest.includes('/') ? '\\' : '/';
    const trimmedRest = rest.replace(/[\\/]+$/, '');
    if (!trimmedRest) {
      return null;
    }
    const parts = trimmedRest.split(/[\\/]+/).filter((segment) => segment.length > 0);
    if (parts.length === 0) {
      return null;
    }
    if (parts.length === 1) {
      return `${drive}${sep}`;
    }
    return `${drive}${sep}${parts.slice(0, -1).join(sep)}`;
  }

  if (cleaned.startsWith('/')) {
    const trimmed = cleaned.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    if (!trimmed) {
      return null;
    }
    const lastSlash = trimmed.lastIndexOf('/');
    if (lastSlash <= 0) {
      return '/';
    }
    return trimmed.slice(0, lastSlash);
  }

  const trimmed = cleaned.replace(/\/{2,}/g, '/').replace(/[\\/]+$/, '');
  const lastSep = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (lastSep <= 0) {
    return null;
  }
  return trimmed.slice(0, lastSep);
}
