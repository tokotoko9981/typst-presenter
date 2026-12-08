export const MAX_QR_URL_LENGTH = 2048;

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/**
 * Validates and normalizes a QR overlay URL.
 * Accepts only `http:` or `https:` URLs without control characters and within MAX_QR_URL_LENGTH.
 * Returns the trimmed URL string if valid, or `null` otherwise.
 */
export function sanitizeQrUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_QR_URL_LENGTH) {
    return null;
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function isValidQrUrl(raw: unknown): boolean {
  return sanitizeQrUrl(raw) !== null;
}
